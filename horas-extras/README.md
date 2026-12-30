# Horas Extras: módulo do SnowCode

Este módulo lê as marcações do **Ponto Web (Humanus)** com o seu login. Ele guarda cada dia e calcula o banco de horas e as HE pelas regras do manual de RH do Grupo OM (GOM MAN-04B).

**Ele só lê.** O cliente aceita apenas 4 chamadas: abrir o login, enviar o login, abrir o menu e ler a grade de marcações. Ele nunca registra ponto.

## O que faz

- **Confere os dias passados no portal** (Marcação Ponto, mesmo login): o dia anterior aparece lá por volta do meio-dia e substitui o que foi lido no Ponto Web (batida desconsiderada sai, ajuste do RH entra). A cada leitura o módulo reconfere os últimos 35 dias, inclusive sábados e domingos. Dia conferido ganha um ✓.
- **Lê as marcações** ao abrir o SnowCode, às 12h, às 18h e quando você clica em **Puxar**. O Ponto Web mostra só o dia de hoje, por isso o módulo guarda cada leitura. Uma marcação antes das 05:00 fecha o dia anterior.
- **Calcula cada dia:**
  - Jornada pelo termo aditivo (EC 141/2026): 8h24 desde 01/12/2026 (42h), 8h desde 01/10/2027 (40h). Até 30/11/2026 era 8h48 (44h), com a compensação do sábado: o dia útil depois de um feriado tinha 9h36. Essa compensação acabou junto com a escala de 44h.
  - O que passar da jornada até a 10ª hora vai para o banco (até 1h36 por dia na de 42h, 2h na de 40h).
  - Acima disso é HE 50%.
  - Domingo e feriado contam como HE 100%.
  - No sábado, 1h vale 1h30 de banco.
- **Avisa** quando a entrada de hoje ainda não foi batida e quando existe HE sem solicitação dentro do prazo (até o próximo dia útil). O aviso de HE tem botões para copiar os horários e para marcar como "já solicitei".
- **Mostra uma tela** com os KPIs do dia e a lista dos últimos dias. Clicar no início ou no fim da HE copia o horário. Também há um campo de motivo, uma caixa "solicitado" e a configuração de feriados extras e do link do formulário da intranet.

No campo **Motivo**, abra **Sugerir motivo**, informe seus e-mails de autoria no Git e selecione os projetos a consultar. O módulo filtra os commits pelos trechos trabalhados dentro do período de HE, no horário de Brasília. A IA configurada recebe até 20 assuntos de commits e até 5 motivos locais anteriores marcados como solicitados para seguir o seu estilo. Revise os commits e o texto antes de clicar em **Usar rascunho**. Isso preenche o motivo local para edição e não envia a solicitação ao RH Flow. Atividades sem commit precisam ser acrescentadas manualmente.

O login fica no cofre do SnowCode (`he.usuario` e `he.senha`). Os cookies da sessão ficam no processo principal do SnowCode e nunca chegam ao módulo; isso exige um SnowCode com `snow.fetch({ sessao })`.

**Consultar RH Flow.** Na Central de Bancos do SnowCode, edite a conexão PostgreSQL usada pelo RH Flow, mantenha **Abrir em somente leitura** e preencha **E-mail no RH Flow** com a conta a consultar. Deixe o campo vazio nas demais conexões. Em Horas Extras, clique em **Consultar RH Flow** para preencher os motivos vazios dos dias com HE exibidos na tabela. Para cada dia, vale a justificativa mais recente de uma solicitação não cancelada dos últimos 90 dias. A marcação de solicitado é manual. Isso exige uma versão do SnowCode com a permissão `rhflow:horas-extras`.

## Desenvolver

```sh
node --test --test-force-exit test/he.test.js # regras + execução real contra um Ponto Web simulado (usa ../SnowCode)
node empacotar.js             # só gera dist/horas-extras-<versao>.zip e o sha256 no module.json
node publicar.js              # empacota e publica nas GitHub Releases (gh logado); --simular só mostra
```

Para publicar uma versão nova, suba `versao` no `module.json` e rode `node publicar.js`.

**Instalar:** em SnowCode → Módulos, cole `https://github.com/wfmsnow123/Modulos-SnowCode/releases/download/horas-extras/module.json`. Como o repositório é privado, cadastre no cofre um token GitHub com o host `api.github.com` e a permissão **Contents: Read**.

Para publicar uma versão nova, aumente `versao` no `module.json` e execute `node publicar.js`. Use `--simular` para conferir os comandos de release sem executá-los.
