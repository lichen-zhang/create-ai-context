import fs from 'fs'
import path from 'path'
import crypto from 'crypto'

const ROOT = process.cwd()
const AI_DIR = path.join(ROOT, '.ai')

const IGNORE_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  '.next',
  '.turbo',
  '.cache',
  'coverage',
  'out',
  '.vercel',
])

const CODE_EXTS = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']
const SCAN_DIRS = [
  'src/components',
  'src/hooks',
  'src/services',
  'src/api',
  'src/pages',
  'src/routes',
  'src/features',
  'src/modules',
  'src/store',
  'src/utils',
  'src/lib',
]

const OUT = {
  AI_CONTEXT: path.join(AI_DIR, 'AI_CONTEXT.json'),
  COMPONENT_MAP: path.join(AI_DIR, 'COMPONENT_MAP.md'),
  COMPONENT_TREE: path.join(AI_DIR, 'COMPONENT_TREE.json'),
  HOOK_MAP: path.join(AI_DIR, 'HOOK_MAP.json'),
  API_MAP: path.join(AI_DIR, 'API_MAP.json'),
  ROUTE_MAP: path.join(AI_DIR, 'ROUTE_MAP.json'),
  DEP_GRAPH: path.join(AI_DIR, 'DEP_GRAPH.json'),
  COMPONENT_REL: path.join(AI_DIR, 'COMPONENT_RELATION_GRAPH.json'),
  HOOK_DEP: path.join(AI_DIR, 'HOOK_DEP_GRAPH.json'),
  API_SCHEMA: path.join(AI_DIR, 'API_SCHEMA_MAP.json'),
}

function ensureDir(p) {
  if (!fs.existsSync(p)) fs.mkdirSync(p, { recursive: true })
}
function rel(p) {
  return path.relative(ROOT, p).replaceAll('\\', '/')
}
function readText(p) {
  try {
    return fs.readFileSync(p, 'utf8')
  } catch {
    return ''
  }
}
function writeJSON(p, obj) {
  fs.writeFileSync(p, JSON.stringify(obj, null, 2))
}
function writeText(p, s) {
  fs.writeFileSync(p, s)
}
function sha1(s) {
  return crypto.createHash('sha1').update(s).digest('hex')
}
function isCodeFile(p) {
  return CODE_EXTS.includes(path.extname(p).toLowerCase())
}

function walk(dirAbs) {
  const out = []
  if (!fs.existsSync(dirAbs)) return out
  const stack = [dirAbs]
  while (stack.length) {
    const cur = stack.pop()
    let entries = []
    try {
      entries = fs.readdirSync(cur, { withFileTypes: true })
    } catch {
      continue
    }
    for (const ent of entries) {
      if (ent.name.startsWith('.')) continue
      const full = path.join(cur, ent.name)
      if (ent.isDirectory()) {
        if (IGNORE_DIRS.has(ent.name)) continue
        stack.push(full)
      } else if (ent.isFile() && isCodeFile(full)) {
        out.push(full)
      }
    }
  }
  return out
}

function readPackageJSON() {
  const p = path.join(ROOT, 'package.json')
  if (!fs.existsSync(p)) return null
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'))
  } catch {
    return null
  }
}

function inferStack(pkg) {
  const deps = { ...(pkg?.dependencies || {}), ...(pkg?.devDependencies || {}) }
  const has = n => Object.prototype.hasOwnProperty.call(deps, n)

  return {
    framework: has('next')
      ? 'next'
      : has('react')
        ? 'react'
        : has('vue')
          ? 'vue'
          : has('svelte')
            ? 'svelte'
            : 'unknown',
    language: has('typescript') ? 'typescript' : 'javascript',
    bundler: has('vite')
      ? 'vite'
      : has('webpack')
        ? 'webpack'
        : has('next')
          ? 'next'
          : 'unknown',
    ui: has('tailwindcss')
      ? 'tailwind'
      : has('antd')
        ? 'antd'
        : has('@mui/material')
          ? 'mui'
          : has('@chakra-ui/react')
            ? 'chakra'
            : 'unknown',
    state: has('zustand')
      ? 'zustand'
      : has('@reduxjs/toolkit') || has('redux')
        ? 'redux'
        : has('mobx')
          ? 'mobx'
          : has('recoil')
            ? 'recoil'
            : has('jotai')
              ? 'jotai'
              : 'unknown',
    router: has('react-router-dom')
      ? 'react-router'
      : has('next')
        ? 'next-router'
        : has('vue-router')
          ? 'vue-router'
          : 'unknown',
    http: has('axios') ? 'axios' : has('ky') ? 'ky' : 'unknown',
    testing: has('vitest')
      ? 'vitest'
      : has('jest')
        ? 'jest'
        : has('@playwright/test')
          ? 'playwright'
          : has('cypress')
            ? 'cypress'
            : 'unknown',
    lint: has('eslint') ? 'eslint' : 'unknown',
    formatter: has('prettier') ? 'prettier' : 'unknown',
  }
}

// Regex (lightweight)
const RE_IMPORT = /import\s+(?:type\s+)?(?:[^'"]+from\s+)?['"]([^'"]+)['"]/g
const RE_EXPORT_NAMED =
  /export\s+(?:type\s+)?(?:const|function|class|interface|type)\s+([A-Za-z0-9_]+)/g
const RE_EXPORT_DEFAULT_FN = /export\s+default\s+function\s+([A-Za-z0-9_]+)?/g
const RE_EXPORT_DEFAULT = /export\s+default\s+([A-Za-z0-9_]+)/g

const RE_COMPONENT_FN =
  /(export\s+)?(default\s+)?function\s+([A-Z][A-Za-z0-9_]*)\s*\(([^)]*)\)\s*\{/g
const RE_COMPONENT_CONST =
  /(export\s+)?const\s+([A-Z][A-Za-z0-9_]*)\s*=\s*\(([^)]*)\)\s*=>\s*\{/g

const RE_HOOK =
  /export\s+(?:const|function)\s+(use[A-Za-z0-9_]*)\s*(?:=\s*\(|\()/g

const RE_AXIOS =
  /\b(axios|apiClient|http|request)\s*\.\s*(get|post|put|patch|delete)\s*\(\s*([`'"])(.+?)\3/g
const RE_FETCH = /\bfetch\s*\(\s*([`'"])(.+?)\1/g

// react-router route path
const RE_ROUTE = /<Route[^>]*\spath\s*=\s*{?\s*([`'"])(.+?)\1\s*}?[^\>]*>/g

function parseImports(src) {
  const out = []
  RE_IMPORT.lastIndex = 0
  let m
  while ((m = RE_IMPORT.exec(src))) out.push(m[1])
  return out
}

function parseExports(src) {
  const named = []
  RE_EXPORT_NAMED.lastIndex = 0
  let m
  while ((m = RE_EXPORT_NAMED.exec(src))) named.push(m[1])

  let def = null
  RE_EXPORT_DEFAULT_FN.lastIndex = 0
  const df = RE_EXPORT_DEFAULT_FN.exec(src)
  if (df?.[1]) def = df[1]

  if (!def) {
    RE_EXPORT_DEFAULT.lastIndex = 0
    const d = RE_EXPORT_DEFAULT.exec(src)
    if (d?.[1]) def = d[1]
  }

  return { named: [...new Set(named)], default: def }
}

function extractComponents(src) {
  const comps = []
  RE_COMPONENT_FN.lastIndex = 0
  let m
  while ((m = RE_COMPONENT_FN.exec(src)))
    comps.push({ name: m[3], kind: 'function', params: (m[4] || '').trim() })

  RE_COMPONENT_CONST.lastIndex = 0
  while ((m = RE_COMPONENT_CONST.exec(src)))
    comps.push({ name: m[2], kind: 'const-arrow', params: (m[3] || '').trim() })

  return comps
}

function extractHooks(src) {
  const hooks = []
  RE_HOOK.lastIndex = 0
  let m
  while ((m = RE_HOOK.exec(src))) hooks.push(m[1])
  return [...new Set(hooks)]
}

function extractApis(src) {
  const apis = []
  RE_AXIOS.lastIndex = 0
  let m
  while ((m = RE_AXIOS.exec(src)))
    apis.push({ via: m[1], method: m[2].toUpperCase(), url: m[4] })

  RE_FETCH.lastIndex = 0
  while ((m = RE_FETCH.exec(src)))
    apis.push({ via: 'fetch', method: 'FETCH', url: m[2] })

  return apis
}

function extractRoutes(src) {
  const routes = []
  RE_ROUTE.lastIndex = 0
  let m
  while ((m = RE_ROUTE.exec(src))) routes.push(m[2])
  return [...new Set(routes)]
}

// Heuristic: try to infer schema from type/interface names near API calls
const RE_TYPE_OR_INTERFACE = /\b(type|interface)\s+([A-Za-z0-9_]+)\b/g

function extractTypeNames(src) {
  const names = []
  RE_TYPE_OR_INTERFACE.lastIndex = 0
  let m
  while ((m = RE_TYPE_OR_INTERFACE.exec(src))) names.push(m[2])
  return [...new Set(names)]
}

function scan() {
  const files = []
  for (const d of SCAN_DIRS) files.push(...walk(path.join(ROOT, d)))
  const uniq = [...new Set(files)]
  uniq.sort()
  return uniq
}

function renderComponentMap(componentFiles) {
  // group by dir
  const groups = new Map()
  for (const f of componentFiles) {
    const dir = path.dirname(f).replaceAll('\\', '/')
    if (!groups.has(dir)) groups.set(dir, [])
    groups.get(dir).push(f)
  }
  const dirs = [...groups.keys()].sort()
  let md = `# COMPONENT MAP\n\n> Auto-generated by \`npm run ai:context\`. Do not edit.\n\n`
  for (const d of dirs) {
    md += `## ${d}\n\n`
    for (const f of groups.get(d).sort())
      md += `- ${path.basename(f)} — \`${f}\`\n`
    md += '\n'
  }
  return md
}

function main() {
  ensureDir(AI_DIR)

  const pkg = readPackageJSON()
  const stack = inferStack(pkg || {})
  const filesAbs = scan()
  const now = new Date().toISOString()

  const depGraph = {}
  const fileMeta = {}

  const componentTree = {} // name -> {file, exports, propsHint}
  const hookMap = {} // hook -> {file}
  const apiMap = [] // {file, method, url, via}
  const routeMap = [] // {file, routes[]}
  const apiSchemaMap = {} // url/method -> {typesHint[]}

  // Relation graphs
  const componentRelation = {} // componentName -> usedBy[]
  const hookDepGraph = {} // hookName -> usedBy[]

  // Helper: build reverse usage by scanning imports (light)
  const importUsers = {} // modulePath (relative file) -> users[]
  for (const fAbs of filesAbs) {
    const rf = rel(fAbs)
    const src = readText(fAbs)
    const imports = parseImports(src)
    depGraph[rf] = imports

    fileMeta[rf] = {
      hash: sha1(src),
      size: Buffer.byteLength(src, 'utf8'),
      header: src.slice(0, 800),
    }

    // naive "import target" mapping for local imports
    for (const im of imports) {
      if (im.startsWith('.') || im.startsWith('/')) {
        // store as raw import string; we'll resolve loosely later
        if (!importUsers[im]) importUsers[im] = []
        importUsers[im].push(rf)
      }
    }

    const exports = parseExports(src)

    // Components
    const isComponentArea =
      rf.includes('src/components') ||
      rf.includes('src/pages') ||
      rf.includes('src/features')
    if (isComponentArea && (rf.endsWith('.tsx') || rf.endsWith('.jsx'))) {
      const comps = extractComponents(src)
      for (const c of comps) {
        componentTree[c.name] = { file: rf, exports, propsHint: c.params || '' }
      }
    }

    // Hooks
    if (rf.includes('src/hooks') || rf.includes('/hooks/')) {
      const hooks = extractHooks(src)
      for (const h of hooks) hookMap[h] = { file: rf }
    }

    // API
    if (rf.includes('src/services') || rf.includes('src/api')) {
      const apis = extractApis(src)
      const typeNames = extractTypeNames(src)
      for (const a of apis) {
        apiMap.push({ file: rf, ...a })
        const key = `${a.method} ${a.url}`
        if (!apiSchemaMap[key]) apiSchemaMap[key] = { typesHint: [] }
        // typesHint: 当前文件出现的类型名（弱线索，但在实际项目里很有用）
        apiSchemaMap[key].typesHint = [
          ...new Set([...apiSchemaMap[key].typesHint, ...typeNames]),
        ]
      }
    }

    // Routes
    if (
      rf.includes('src/pages') ||
      rf.includes('src/routes') ||
      rf.includes('src/router')
    ) {
      const routes = extractRoutes(src)
      if (routes.length) routeMap.push({ file: rf, routes })
    }
  }

  // Dedup API
  const apiKey = a => `${a.file}|${a.method}|${a.url}|${a.via}`
  const apiUniq = [...new Map(apiMap.map(a => [apiKey(a), a])).values()]

  // Build component map markdown (only src/components)
  const componentFiles = filesAbs
    .map(rel)
    .filter(
      f =>
        f.includes('src/components') &&
        (f.endsWith('.tsx') || f.endsWith('.jsx'))
    )
  writeText(OUT.COMPONENT_MAP, renderComponentMap(componentFiles))

  // Relation graphs (heuristic):
  // We link "component file base name" to users that import it via relative paths.
  // This isn't perfect, but gives AI a great starting point.
  const fileToComponentNames = {}
  for (const [name, info] of Object.entries(componentTree)) {
    if (!fileToComponentNames[info.file]) fileToComponentNames[info.file] = []
    fileToComponentNames[info.file].push(name)
  }

  function resolveLocalImport(fromFile, importStr) {
    // Resolve relative import to a file path, try extensions and index files
    if (!importStr.startsWith('.')) return null
    const fromDir = path.dirname(path.join(ROOT, fromFile))
    const base = path.normalize(path.join(fromDir, importStr))
    const candidates = [
      base,
      ...CODE_EXTS.map(ext => base + ext),
      ...CODE_EXTS.map(ext => path.join(base, 'index' + ext)),
    ]
    for (const c of candidates) {
      if (fs.existsSync(c) && fs.statSync(c).isFile()) return rel(c)
    }
    return null
  }

  // Build reverse: file -> users
  const fileUsedBy = {} // resolvedFile -> users[]
  for (const [file, imports] of Object.entries(depGraph)) {
    for (const im of imports) {
      const resolved = resolveLocalImport(file, im)
      if (!resolved) continue
      if (!fileUsedBy[resolved]) fileUsedBy[resolved] = []
      fileUsedBy[resolved].push(file)
    }
  }

  // componentRelation: componentName -> usedByFiles[]
  for (const [compName, info] of Object.entries(componentTree)) {
    const users = fileUsedBy[info.file] || []
    componentRelation[compName] = [...new Set(users)].sort()
  }

  // hookDepGraph: hookName -> usedByFiles[]
  for (const [hookName, info] of Object.entries(hookMap)) {
    const users = fileUsedBy[info.file] || []
    hookDepGraph[hookName] = [...new Set(users)].sort()
  }

  // Stats
  const stats = { totalFiles: filesAbs.length, byExt: {}, byDir: {} }
  for (const fAbs of filesAbs) {
    const f = rel(fAbs)
    const ext = path.extname(f).toLowerCase()
    stats.byExt[ext] = (stats.byExt[ext] || 0) + 1
    const top = f.split('/').slice(0, 2).join('/')
    stats.byDir[top] = (stats.byDir[top] || 0) + 1
  }

  const entrypoints = [
    'src/main.tsx',
    'src/main.ts',
    'src/index.tsx',
    'src/index.ts',
    'src/App.tsx',
    'src/app.tsx',
  ].filter(p => fs.existsSync(path.join(ROOT, p)))

  // Write outputs
  writeJSON(OUT.DEP_GRAPH, { generatedAt: now, depGraph })
  writeJSON(OUT.COMPONENT_TREE, { generatedAt: now, components: componentTree })
  writeJSON(OUT.HOOK_MAP, { generatedAt: now, hooks: hookMap })
  writeJSON(OUT.API_MAP, { generatedAt: now, apis: apiUniq })
  writeJSON(OUT.ROUTE_MAP, { generatedAt: now, routes: routeMap })
  writeJSON(OUT.COMPONENT_REL, { generatedAt: now, componentRelation })
  writeJSON(OUT.HOOK_DEP, { generatedAt: now, hookDepGraph })
  writeJSON(OUT.API_SCHEMA, { generatedAt: now, apiSchemaMap })

  const aiLayerFiles = [
    '.ai/agent.md',
    '.ai/stack.md',
    '.ai/architecture.md',
    '.ai/conventions.md',
    '.ai/codebase.md',
    '.ai/task_workflow.md',
    '.ai/readme.md',
    '.ai/AI_CONTEXT.json',
    '.ai/COMPONENT_MAP.md',
  ].filter(p => fs.existsSync(path.join(ROOT, p)))

  const aiContext = {
    generatedAt: now,
    project: {
      name: pkg?.name || null,
      private: pkg?.private ?? null,
      packageManager: pkg?.packageManager || null,
      scripts: pkg?.scripts ? Object.keys(pkg.scripts).sort() : [],
    },
    stack,
    aiLayer: {
      presentFiles: aiLayerFiles,
      recommendedReadOrder: [
        '.ai/agent.md',
        '.ai/stack.md',
        '.ai/architecture.md',
        '.ai/conventions.md',
        '.ai/task_workflow.md',
        '.ai/COMPONENT_MAP.md',
        '.ai/AI_CONTEXT.json',
      ].filter(p => fs.existsSync(path.join(ROOT, p))),
    },
    codebase: {
      scanRoots: SCAN_DIRS,
      entrypoints,
      stats,
      indexes: {
        componentCount: Object.keys(componentTree).length,
        hookCount: Object.keys(hookMap).length,
        apiCallCount: apiUniq.length,
        routeFilesCount: routeMap.length,
      },
    },
    maps: {
      components: componentTree,
      hooks: hookMap,
      apis: apiUniq,
      routes: routeMap,
      componentRelation,
      hookDepGraph,
      apiSchemaMap,
    },
    depGraph,
    fileMeta,
  }

  writeJSON(OUT.AI_CONTEXT, aiContext)

  console.log('✅ .ai generated:')
  Object.values(OUT).forEach(p => console.log(' -', rel(p)))
}

main()
