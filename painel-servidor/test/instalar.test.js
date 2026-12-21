// instalar.sh: o docker-compose.override.yml é refeito a cada atualização, então o domínio próprio do painel
// vem do .env (PAINEL_DOMINIO), nunca de edição à mão no override.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'instalar.sh');

function override(env) {
  const base = { DOMINIO: 'n8n.exemplo.com', REDE: 'host', REDE_N8N: 'n8n_default', RESOLVER: 'letsencrypt', ENTRADA: 'websecure' };
  const r = spawnSync('bash', [SCRIPT, '--gerar-override'], { env: { PATH: process.env.PATH, ...base, ...env }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}

test('instalar.sh: sem PAINEL_DOMINIO, o painel continua em /painel no domínio do n8n', () => {
  const y = override({});
  assert.match(y, /routers\.painel-nodus\.rule=Host\(`n8n\.exemplo\.com`\) && PathPrefix\(`\/painel`\)/);
  assert.match(y, /stripprefix\.prefixes=\/painel/);
  assert.doesNotMatch(y, /painel-nodus-dominio/);
});

test('instalar.sh: com PAINEL_DOMINIO, o painel ganha o endereço dele e o antigo fica até PAINEL_ROTA_ANTIGA=0', () => {
  const y = override({ PAINEL_DOMINIO: 'painel.exemplo.com.br' });
  assert.match(y, /routers\.painel-nodus-dominio\.rule=Host\(`painel\.exemplo\.com\.br`\)\n/);
  assert.match(y, /routers\.painel-nodus-dominio\.tls\.certresolver=letsencrypt/);
  assert.match(y, /routers\.painel-nodus-dominio\.service=painel-nodus/);
  assert.match(y, /routers\.painel-nodus\.rule=Host\(`n8n\.exemplo\.com`\) && PathPrefix\(`\/painel`\)/, 'a rota antiga continua durante a troca');

  const so = override({ PAINEL_DOMINIO: 'painel.exemplo.com.br', PAINEL_ROTA_ANTIGA: '0' });
  assert.match(so, /routers\.painel-nodus-dominio\.rule=Host\(`painel\.exemplo\.com\.br`\)/);
  assert.doesNotMatch(so, /PathPrefix\(`\/painel`\)/, 'a rota no domínio do n8n saiu');
  assert.doesNotMatch(so, /stripprefix/);
});

test('instalar.sh: PAINEL_DOMINIO com caractere estranho é recusado (não vai parar dentro da regra do Traefik)', () => {
  const r = spawnSync('bash', [SCRIPT, '--gerar-override'], { env: { PATH: process.env.PATH, DOMINIO: 'n8n.exemplo.com', REDE: 'host', PAINEL_DOMINIO: 'painel.exemplo.com`) || Host(`x' }, encoding: 'utf8' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /PAINEL_DOMINIO/);
});

test('instalar.sh: cria a SEGREDO_CHAVE quando falta e nunca troca uma que já existe', () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'instalar-'));
  const rodar = () => execFileSync('bash', [SCRIPT, '--garantir-segredo'], { cwd: pasta, encoding: 'utf8' });
  fs.writeFileSync(path.join(pasta, '.env'), 'N8N_API_KEY=abc\nSEGREDO_CHAVE=\n');
  const saida = rodar();
  const linhas = () => fs.readFileSync(path.join(pasta, '.env'), 'utf8').split('\n').filter((l) => l.startsWith('SEGREDO_CHAVE='));
  assert.equal(linhas().length, 1, 'a linha vazia foi trocada, não duplicada');
  const valor = linhas()[0].slice('SEGREDO_CHAVE='.length);
  assert.equal(Buffer.from(valor, 'base64').length, 32);
  assert.ok(!saida.includes(valor), 'a chave não aparece na tela');
  rodar();
  assert.deepEqual(linhas(), [`SEGREDO_CHAVE=${valor}`], 'rodar de novo não troca a chave (trocar trancaria todo mundo fora)');
  assert.match(fs.statSync(path.join(pasta, '.env')).mode.toString(8), /600$/);
  fs.rmSync(pasta, { recursive: true });
});
