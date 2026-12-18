# Projetos TAS

Abra **Projetos TAS**, gere o token pessoal (`dpj_…`) no site do TAS e cole na tela. O módulo confere o token com o TAS e só então o guarda em **API e Tokens**, com a etiqueta `tas.token`, o host `projetostas.grupoom.com.br` e sem acesso das IAs. Para trocar, use **Trocar token**. O módulo consulta o cofre apenas no processo principal. A fila em `snow.config` contém os textos das propostas e uma impressão SHA-256 da credencial para evitar envios com outra conta.

Em **Projetos TAS**, escolha a pasta, busque o projeto ativo e clique em **Vincular**. O arquivo `.snow/tas.json` contém apenas o código. **Atualizar** ignora o cache de 30 segundos. A lista consulta o WSJF de seis projetos por página. Após 429, aguarde o prazo indicado e atualize.

A IA usa `tas_ver_projeto`, `tas_buscar_fases`, `tas_listar_rascunhos` e `tas_propor`. Exemplo de proposta:

```json
{"tipo":"atualizar_fase","alvo":"F-123","campos":{"responsaveis":{"operacao":"adicionar","valores":["Ana"]}}}
```

Listas aceitam adicionar, remover e substituir. Também há criar_fase, comentar e atualizar_projeto. Revise o corpo de cada requisição na tela antes de aprovar. Em conflito sem alteração dos campos, o módulo tenta uma vez com a nova versão. Se houver divergência, revise a diferença. Para envios incertos, clique em **Conferir no TAS**. Compare possíveis duplicatas no painel antes de confirmar. A API não oferece exclusão.

## Linha do tempo e etapas detectadas

Com o projeto vinculado, a tela mostra um resumo (progresso, fases finalizadas/total, atrasadas) e uma linha do tempo das fases: barras por início e fim, cor por status, marcador de **hoje**, contorno vermelho para atrasada, base escura para caminho crítico e listras para bloqueada. Fases sem início ou fim aparecem numa lista à parte.

**Analisar atividade** lê o histórico do Git do projeto local (canal `git:log`, últimos 2000 commits, merges ignorados), no período informado ou, por padrão, desde o início da fase mais antiga (90 dias se nenhuma tiver data). A IA (`ia.redigir`) agrupa os commits em etapas; sem IA, ou se ela responder fora do formato, o módulo agrupa por intervalo de 7 dias sem commits. Cada etapa é casada com uma fase pelo código `F-nnn` na mensagem do commit ou pelas palavras do título (mais a sobreposição de datas). A atividade aparece tracejada no Gantt.

- Etapa que casa com fase finalizada (ou encerrada há 7+ dias) e a fase sem data ou com datas a mais de 3 dias de diferença: sugere `atualizar_fase` com início = 1º commit e fim = último.
- Etapa sem fase (2+ commits): sugere `criar_fase` com título, descrição (resumo dos commits), datas e status Finalizado se encerrada (senão Em desenvolvimento).
- **Adicionar à fila** só cria o rascunho; o envio continua exigindo aprovação item a item em **Revisar propostas**.

Permissões novas: `nucleo:git:log` (ler o histórico) e `ia` (agrupar e titular as etapas). O texto dos assuntos dos commits vai à IA instalada; use o período e o botão só em projetos em que isso é aceitável.

## Pacote e instalação

Com Node.js e `SNOWCODE_DIR` apontando para o clone do SnowCode com dependências instaladas, rode `node --test` e `node empacotar.js`. Também é possível instalar `fflate@0.8.3` localmente para empacotar. O teste de integração usa o clone e rede simulada.

Para publicar uma versão nova, aumente `versao` no `module.json` e rode `node publicar.js` (ou `node ../ferramentas/publicar.js`). O comando cria a release fixa e atualiza o manifesto móvel. Use `--simular` para apenas conferir os comandos. Em **Módulos**, cole `https://github.com/wfmsnow123/Modulos-SnowCode/releases/download/projetos-tas/module.json`. Como o repositório é privado, o cofre precisa de um token GitHub para o host `api.github.com` com **Contents: Read**.
