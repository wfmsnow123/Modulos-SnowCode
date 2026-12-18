# Cloud SQL Proxy

Sobe o Cloud SQL Auth Proxy escondido (sem terminal aberto) quando o SnowCode abre e encerra junto com o app.

Comando equivalente:

```
C:\SQLCloudGCP\cloud-sql-proxy.x64.exe --port 5432 --auto-iam-authn db-sql-om:us-central1:pg-grom
```

- Se o proxy cair, tenta de novo (5 s, dobrando até 60 s).
- Se a porta 5432 já estiver em uso (proxy aberto à mão ou sobra de outra sessão), usa o que já está rodando e confere de novo a cada minuto.
- Se o SnowCode travar ou for fechado à força, um vigia escondido encerra o proxy em até 2 s.
- A saída do proxy vai para o log do SnowCode, com o prefixo `módulo cloud-sql-proxy:`.
- O SnowCode entrega aos módulos um ambiente quase vazio. O módulo remonta `APPDATA`/`USERPROFILE` a partir da pasta do usuário para o proxy achar o login do gcloud (`gcloud auth application-default login`).

Para usar outro executável, instância ou porta, grave na configuração do módulo as chaves `exe` (texto), `args` (lista de textos) e `porta` (número).

Teste manual com o proxy real: `node test/real.js`.
