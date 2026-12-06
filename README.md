# Tester Agent Lab

Base sintética independiente para probar ACC v8.1 con la EDT TaskFlow. Adaptada del monorepo base agent_test_app (commit d81861474057362187ba220e4ee53dde9c40782e). No se incluyen datos reales, credenciales ni la EDT original.

## Estructura

- apps/web: React, Vite, TypeScript; pantalla base y cliente health.
- apps/api: Node HTTP, TypeScript; GET /api/health y prueba de regresión 404.
- packages/contracts: HealthResponse compartido.
- .github/workflows/ci.yml: build y test, sin despliegue.
- .pstack/reference.json: referencia Pstack fijada al commit auditado por ACC.

## Ejecución local

Node 22. Desde la raíz:

```sh
npm install --ignore-scripts --no-audit --no-fund
npm run build
npm test
```

En terminales separadas: npm run dev:api (127.0.0.1:3001) y npm run dev:web (127.0.0.1:5174). No colisionan con ACC.

## Backlog sintético (sin implementar)

| WBS | Entregable | Dependencias |
|---|---|---|
| T01.001 | Task y DTO de creación, mantener HealthResponse | Ninguna |
| T02.001 | GET/POST /api/tasks, almacenamiento en memoria | T01.001 |
| T02.002 | PATCH /api/tasks/:id, validaciones 400/404 | T02.001 |
| T02.003 | Pantalla React para listar, crear y completar tareas | T02.001, T02.002 |
| T03.001 | Pruebas de comportamiento y health | T02.003 |
| T03.002 | Aceptación humana en navegador | T03.001 |

La EDT original nombra otro repositorio de piloto; para este experimento seleccionar explícitamente CarloAguirre/tester_agent_lab en ACC y usar el flujo genérico v8.1. No usar el allowlist del piloto histórico.

Sugerencia de alcance de planificación: directorios packages/contracts/src, apps/api/src, apps/api/test, apps/web/src; máximo 5 actividades AGENT. Mantener la aceptación QA humana. Estas sugerencias no son una autorización: el operador define el alcance en ACC.

Sin autenticación, base de datos, despliegue o servicios externos. Mantener CI, pruebas existentes y main fuera de las modificaciones de ejecución del agente. La base usa dependencias directas fijadas; no se ha generado lockfile todavía.
