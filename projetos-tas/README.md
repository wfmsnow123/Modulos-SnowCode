# Projetos TAS

No SnowCode, abra **API e Tokens** e cadastre o token pessoal `dpj_…` com a etiqueta exata `tas.token` e o host `projetostas.grupoom.com.br`. Deixe o acesso direto das IAs e a exportação para o ambiente desativados. O módulo consulta o cofre apenas no processo principal. A fila em `snow.config` contém os textos das propostas e uma impressão SHA-256 da credencial para evitar envios com outra conta.

Em **Projetos TAS**, escolha a pasta, busque o projeto ativo e clique em **Vincular**. O arquivo `.snow/tas.json` contém apenas o código. **Atualizar** ignora o cache de 30 segundos. A lista consulta o WSJF de seis projetos por página. Após 429, aguarde o prazo indicado e atualize.

A IA usa `tas_ver_projeto`, `tas_buscar_fases`, `tas_listar_rascunhos` e `tas_propor`. Exemplo de proposta:

```json
{"tipo":"atualizar_fase","alvo":"F-123","campos":{"responsaveis":{"operacao":"adicionar","valores":["Ana"]}}}
```

Listas aceitam adicionar, remover e substituir. Também há criar_fase, comentar e atualizar_projeto. Revise o corpo de cada requisição na tela antes de aprovar. Em conflito sem alteração dos campos, o módulo tenta uma vez com a nova versão. Se houver divergência, revise a diferença. Para envios incertos, clique em **Conferir no TAS**. Compare possíveis duplicatas no painel antes de confirmar. A API não oferece exclusão.

## Pacote e instalação

Com Node.js e `SNOWCODE_DIR` apontando para o clone do SnowCode com dependências instaladas, rode `node --test` e `node empacotar.js`. Também é possível instalar `fflate@0.8.3` localmente para empacotar. O teste de integração usa o clone e rede simulada.

Para publicar, substitua `GITHUB_OWNER/REPO` em `module.json` (campo `url`), empacote novamente e anexe os dois arquivos de `dist/` à release `v1.0.0`. Em **Módulos**, instale pela URL HTTPS indicada em `manifest`, confira as permissões e ative. O pacote local usa URLs provisórias.
