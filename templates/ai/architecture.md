# Architecture Rules

- UI 与逻辑分离：组件负责渲染，hooks 负责编排
- API 必须走 services/api 层，禁止组件里直接 fetch/axios
- 状态：局部优先，全局用 store
