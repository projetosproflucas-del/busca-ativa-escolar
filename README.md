# Permanência Ativa — Família × Escola × Rede de Proteção

Sistema web para **permanência escolar**, criado e idealizado por
**Lucas Henrique Moreira Soares**, professor e assistente social.

> Autor: Lucas Henrique. Professor e assistente social.

## O que faz

- Chamada, alunos com falta, alerta de faltas e busca ativa
  (3 faltas seguidas sem justificativa abrem o caso, orientação Seduc/GO)
- Leitor inteligente da chamada por foto/PDF (nome + marcação na última coluna)
- Notificações/mediações, corredor, atrasados e Saída Segura
- Portal dos responsáveis (CPF + senha própria)
- Conselho Tutelar / Rede de Proteção (só casos encaminhados)
- Acompanhamento pedagógico, Mediação Professores e Reunião de Liderança
- Painel de controle da gestão, chat interno, Posso ajudar (PPP/Regimento) e LGPD
- Perfis: ADM, gestor, coordenação, coordenador de turno, professor,
  secretaria, rede de proteção e responsável — com permissões por usuário

## Como rodar

1. Crie um projeto no [Supabase](https://supabase.com).
2. No SQL Editor, rode o arquivo `schema.sql` deste repositório.
3. Copie `config.example.js` para `config.js` e preencha a URL e a chave
   **anon/public** do seu projeto. **Nunca** use a chave `service_role`
   no navegador e **nunca** publique seu `config.js` real.
4. Sirva os arquivos estáticos (ex.: Netlify, GitHub Pages ou servidor próprio).
5. Crie os primeiros usuários pela interface, com os e-mails reais da sua escola.

Nenhum dado pessoal, CPF, telefone, e-mail real ou segredo é distribuído
neste repositório. Use apenas dados fictícios em testes.

## Autoria e citação

Idealizador e autor: **Lucas Henrique Moreira Soares**.
Veja `AUTHORS.md` e `CITATION.cff` para citar este trabalho.

O desenvolvimento do código contou com apoio de ferramentas de inteligência
artificial sob direção do autor, que definiu requisitos, testou e aprovou
cada versão.

## Licença

GNU Affero General Public License v3.0 ou posterior
(**AGPL-3.0-or-later**). Veja o arquivo `LICENSE`.

Quem usar, modificar ou oferecer este sistema como serviço em rede deve
manter o código-fonte aberto sob a mesma licença e preservar os avisos
de autoria.
