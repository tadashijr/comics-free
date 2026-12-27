# Comics Free

**[Página e download](https://tadashijr.github.io/comics-free/)** · [Histórico de versões](CHANGELOG.md)

Leitor Android offline de CBR, CBZ, pastas de imagens, EPUB, MOBI/AZW3 e PDF (sem DRM nem senha). Pacote `app.comicsfree.reader`, Android 8.0+.

Inclui leitura quadro a quadro (`panels.ts`), voz do Android (`speech.ts`), tradução de trechos (`translate.ts`), agrupamento de séries (`series.ts`) e plano de leitura com lembretes (`plan.ts`).

## Estrutura

| Caminho | Conteúdo |
|---|---|
| `android/src/.../Core.java` | Armazenamento, ZIP, identificação de formato, StarDict. Java puro, sem API Android |
| `android/src/.../MainActivity.java` | WebView, seletor de arquivos, ponte `Native` |
| `web/src/` | Interface em TypeScript: `comic.ts`, `book.ts`, `dict.ts`, `importer.ts` |
| `web/src/pdf.ts` | Leitor de PDF e extração do texto (pdf.js, carregado sob demanda) |
| `web/src/plan.ts` e `android/.../Reminder*.java` | Plano de leitura e lembretes |
| `docs/` | Página de download (GitHub Pages) |
| `dev/` | Servidor de teste no PC e testes de ponta a ponta |

## Comandos

```sh
npm install --ignore-scripts
sh build-apk.sh                 # gera build/ComicsFree.apk
sh dev/test.sh <arquivos> <capturas>
adb install -r build/ComicsFree.apk
```

O build não usa Gradle. As dependências do Ubuntu estão no topo de `build-apk.sh`.

## Decisões

- CBR é convertido em ZIP sem recompressão ao ser importado; a leitura de páginas é igual para CBR e CBZ.
- Os arquivos são copiados para a área privada do app. Desinstalar apaga biblioteca e notas.
- Scripts embutidos em livros são bloqueados por CSP.
- A chave de assinatura não está no repositório. Um APK compilado por outra pessoa tem outra assinatura e não atualiza a versão oficial.
- Lembretes usam alarme inexato, para não exigir permissão especial; podem atrasar alguns minutos.

Componentes de terceiros: [LICENCAS.md](LICENCAS.md).
