# Verificações locais — 4 de dezembro de 2026

## Conector MCP

- `npm run check`: compilação TypeScript aprovada.
- `npm run build`: geração de JavaScript aprovada. No Windows desta sessão foi necessária execução autorizada devido ao bloqueio de escrita do sandbox na pasta build.
- `npm test`: testes de isolamento/reentrega/paginação, aprovação/idempotência/falha ambígua, transferência/limite e integração com o WhatsApp existente.
- Ponte validada com cliente oficial MCP por Streamable HTTP real em loopback sobre motor simulado: leitura do histórico, consulta e transferência de imagem, aprovar/enviar, deduplicação, isolamento de tenant/subject, recusa de contexto alterado, bloqueio automático por modalidade e parada após transferência para humano. Não equivale a teste com WhatsApp ou Claude reais.
- Quatro testes do serviço MCP passaram. Sintaxe do instalador opcional verificada com `bash -n instalar/social-connect.sh`; script não executado na VPS.
- SDK oficial instalado com lockfile. Nenhuma chamada de envio real realizada.
- MCP Inspector e contas ChatGPT/Claude: não validados. Exigem endpoint público, OAuth e credenciais de homologação; não há URL publicada.

## Login com Google Authenticator

- Testes do módulo: vetor RFC 6238, confirmação de cadastro, senha, TOTP, replay, recuperação de uso único, sessão, expiração e reinício aprovados.
- Teste HTTP: chave original perde acesso após cadastro; sessão 2FA funciona e logout revoga acesso. Aprovado.
- Os três testes existentes do painel passaram.
- Verificação sintática dos scripts e `git diff --check`: aprovados.
- Não houve teste visual em navegador nem ativação na VPS.

## Regressão existente

A suíte geral foi executada e não passou integralmente. Testes de scripts shell/nginx dependem de Linux/WSL, e esta máquina não tem distribuição WSL instalada. O teste `revogar, excluir e reiniciar` também compara modo POSIX 0600; Windows retorna 0666 (438 em decimal), causando falha. O código de produção já reconhece essa diferença de permissões no Windows. Não foram removidas as verificações existentes para ocultar as falhas.

Na rodada focada posterior com autenticação, painel e protocolo: 12 de 13 testes passaram; a única falha foi a comparação POSIX acima. Validar a suíte completa em Linux antes da implantação.
