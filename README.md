# Módulos do SnowCode

Este repositório reúne módulos independentes do SnowCode. Cada pasta é um módulo e é publicado em releases próprias, evitando colisões de manifesto e de pacote.

## Módulos

- [Horas Extras](horas-extras/): leitura de marcações do Ponto Web e cálculo de banco/horas extras.
- [Projetos TAS](projetos-tas/): consulta e propostas para projetos TAS.
- [Cloud SQL Proxy](cloud-sql-proxy/): sobe o Cloud SQL Auth Proxy em segundo plano enquanto o SnowCode está aberto.

## Criar um módulo

1. Copie a estrutura de um módulo existente para uma nova pasta.
2. Use o mesmo valor para `id` no `module.json`, nome da pasta e tag móvel. Por exemplo, `meu-modulo` usa a pasta `meu-modulo/` e a tag `meu-modulo`.
3. Declare `main`, `renderer` e `estilos` no manifesto e mantenha os arquivos correspondentes na pasta.
4. Inclua um `publicar.js` que chame `require('../ferramentas/publicar').publicar(__dirname)`.

## Publicar

Em uma pasta de módulo, aumente `versao` no `module.json`, faça commit das mudanças e rode:

```sh
node publicar.js
```

O publicador usa `gh` autenticado como `wfmsnow123`, recusa uma versão já existente e uma pasta com alterações não commitadas. Ele cria a release fixa `<id>-v<versao>` com `<id>-<versao>.zip` e `module.json`, e atualiza a release móvel `<id>` apenas com `module.json`.

Para revisar sem alterar o GitHub:

```sh
node publicar.js --simular
```

O manifesto a ser colado no SnowCode é `https://github.com/wfmsnow123/Modulos-SnowCode/releases/download/<id>/module.json`. Para baixar módulos privados, guarde no cofre um token GitHub com host `api.github.com` e permissão **Contents: Read**.
