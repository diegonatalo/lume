<!-- Arquivo gerado pelo readme-kit. Não edite aqui: altere docs/readme/ e rode "readme-kit build". -->
<div align="center">

<img src="docs/assets/banner.svg" alt="Lume: Presets de foto aplicados a uma pasta inteira, no seu computador. Stack: Electron, React 19, TypeScript 5, Tailwind CSS 4" width="100%" />

<a href="https://github.com/diegonatalo/lume/releases"><img src="docs/assets/btn-demo.svg" alt="Baixar o app ↗" height="46" /></a>

[![CI](https://github.com/diegonatalo/lume/actions/workflows/ci.yml/badge.svg)](https://github.com/diegonatalo/lume/actions/workflows/ci.yml)
![React](https://img.shields.io/badge/React_19-20232a?style=flat-square&logo=react&logoColor=61dafb)
![TypeScript](https://img.shields.io/badge/TypeScript_5-3178c6?style=flat-square&logo=typescript&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS_4-06b6d4?style=flat-square&logo=tailwindcss&logoColor=white)
![Desktop](https://img.shields.io/badge/app-desktop-f2c46d?style=flat-square)
![Offline](https://img.shields.io/badge/fotos-n%C3%A3o_saem_do_computador-2c2c35?style=flat-square)
![Licença](https://img.shields.io/badge/licen%C3%A7a-MIT-16a34a?style=flat-square)

<a href="#como-funciona">Como funciona</a> · <a href="#rodando-localmente">Rodando localmente</a> · <a href="#próximos-passos">Próximos passos</a>

</div>

## Sobre

Escolha uma pasta, veja as fotos numa galeria, escolha um preset e clique em aplicar: o Lume cria uma subpasta com o nome do preset e grava ali todas as fotos editadas. Tudo roda no seu computador, sem conta e sem enviar nada para a internet.

Nasceu para substituir um fluxo manual: as fotos do feed eram editadas por um script em Python. O Lume transforma esse script num produto, com prévia, fila em paralelo e detecção do que já foi editado.

**Stack:** Electron · React 19 · TypeScript 5 · Tailwind CSS 4 · electron-vite · sharp (libvips) · Zod · Vitest · Playwright

## Destaques

- **Seguro por padrão.** Renderer em sandbox, com isolamento de contexto e sem Node; o preload expõe só uma ponte com IPC tipado e validado com zod.
- **Originais intocadas.** A edição vai para uma subpasta com o nome do preset; as fotos de origem nunca são alteradas.
- **Testado de verdade.** Vitest na lógica e Playwright abrindo o app compilado, com o axe (WCAG 2.1 A e AA) em cada tela, no Windows e no Linux.

## Funcionalidades

- **Base do app.** Janela Electron com React e Tailwind, IPC tipado e CI no Windows e no Linux. A galeria e os presets chegam na Fase 1.

## Como funciona

| Camada | O que faz |
|---|---|
| **Interface** | React em uma janela com `sandbox` e `contextIsolation`, sem Node. Fala com o resto só por `window.lume`. |
| **Preload** | Expõe `invoke` e `on`, e recusa qualquer canal fora do contrato. |
| **IPC** | Cada canal tem um schema do zod em `src/shared/ipc.ts`; o processo principal valida a entrada e só aceita chamadas da página do próprio app. |
| **Processo principal** | Sistema de arquivos, fila de trabalhos e gravação. |

## Rodando localmente

Requer [Node.js](https://nodejs.org) 24 e [pnpm](https://pnpm.io).

```bash
git clone https://github.com/diegonatalo/lume.git
cd lume
pnpm install    # também baixa o binário do Electron
pnpm dev        # abre o app com recarga automática
```

| Comando | O que faz |
|---|---|
| `pnpm dev` | Abre o app em modo de desenvolvimento |
| `pnpm build` | Confere os tipos e compila o app em `out/` |
| `pnpm start` | Abre o app compilado |
| `pnpm lint` | Roda o ESLint (falha com qualquer aviso) |
| `pnpm format` | Formata o código com o Prettier |
| `pnpm typecheck` | Confere os tipos do processo principal e da interface |
| `pnpm typecheck:node` | Confere os tipos do processo principal, do preload e dos testes |
| `pnpm typecheck:web` | Confere os tipos da interface |
| `pnpm test` | Roda os testes (Vitest) |
| `pnpm test:watch` | Roda os testes a cada mudança |
| `pnpm test:e2e` | Compila e roda os testes de ponta a ponta (Playwright) |
| `pnpm postinstall` | Baixa o binário do Electron (roda sozinho no `pnpm install`) |
| `pnpm build:unpack` | Gera o app empacotado numa pasta, sem instalador |
| `pnpm build:win` | Gera o instalador do Windows |
| `pnpm build:linux` | Gera o AppImage e o `.deb` |

### Testes

```bash
pnpm test
```

Usa [Vitest](https://vitest.dev). Os testes cobrem a validação do IPC (entrada inválida, erros conhecidos e escondidos), a configuração de segurança da janela e a lista de canais que o preload aceita.

Para reexecutar ao salvar: `pnpm test:watch`.

Os testes de ponta a ponta (Playwright, em `e2e/`) abrem o app compilado com um perfil descartável e conferem que a página não tem acesso ao Node, que canais fora do contrato são recusados e que a tela passa no [axe](https://github.com/dequelabs/axe-core) (WCAG 2.1, níveis A e AA).

```bash
pnpm exec playwright install   # só na primeira vez
pnpm test:e2e
```

## Estrutura

<details>
<summary>Ver a árvore de pastas</summary>

```text
src/
  main/         processo principal: janela, segurança, IPC
  preload/      ponte mínima window.lume (só canais do contrato)
  renderer/     interface em React e Tailwind
  shared/       código puro dos dois lados: contrato do IPC
e2e/            testes de ponta a ponta (Playwright com Electron)
docs/readme/    textos deste README (gerado pelo readme-kit)
```

</details>

## Próximos passos

- [ ] Fase 1: galeria da pasta, preset `dark-aesthetic`, aplicação em paralelo com manifesto e duplicatas.
- [ ] Fase 2: mais presets, editor com prévia ao vivo, presets próprios e importação de `.cube`.
- [ ] Fase 3: instalador e "Abrir no Lume" no menu de contexto do Explorer.

## Créditos e licença

- Distribuído sob a licença **MIT**. Veja o arquivo [LICENSE](LICENSE).

<br />

<div align="center">
<sub>Feito com 💛 para editar o feed sem abrir um editor de fotos.<br />
© 2026 Diego Natalo · <a href="https://diegonatalo.dev">Portfólio</a> · <a href="https://www.linkedin.com/in/diegonatalo/">LinkedIn</a> · <a href="https://github.com/diegonatalo">GitHub</a></sub>
</div>
