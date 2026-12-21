// Cópia fora da VPS: a conferência do arquivo criptografado (antes de enviar) não pode dar falso erro.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'backup-externo.sh');
const temGpg = spawnSync('gpg', ['--version']).status === 0;

/** Monta um pacote como o do script, criptografa com a senha e devolve o caminho do .gpg. */
function pacoteCriptografado(pasta, senhaArquivo, ordem) {
  const pacote = path.join(pasta, 'pacote');
  fs.mkdirSync(path.join(pacote, 'painel', 'arquivos'), { recursive: true });
  fs.writeFileSync(path.join(pacote, 'painel', 'painel.db'), Buffer.alloc(3_000_000, 7));
  for (let i = 0; i < 4; i++) fs.writeFileSync(path.join(pacote, 'painel', 'arquivos', `doc${i}.pdf`), Buffer.alloc(300_000, i));
  fs.writeFileSync(path.join(pacote, '.env'), 'EXEMPLO=1\n');
  const tgz = path.join(pasta, 'pacote.tar.gz');
  execFileSync('tar', ['-C', pacote, '-czf', tgz, ...ordem]);
  const saida = path.join(pasta, 'painel-nodus-teste.tar.gz.gpg');
  execFileSync('gpg', ['--batch', '--yes', '--quiet', '--pinentry-mode', 'loopback', '--passphrase-file', senhaArquivo, '--symmetric', '--cipher-algo', 'AES256', '-o', saida, tgz]);
  return saida;
}

function verificar(arquivo, senhaArquivo) {
  return spawnSync('bash', [SCRIPT, '--verificar', arquivo], { env: { ...process.env, SENHA_ARQUIVO: senhaArquivo }, encoding: 'utf8' });
}

test('backup externo: a conferência aceita a cópia mesmo com o banco antes dos anexos no pacote', { skip: !temGpg && 'sem gpg nesta máquina' }, () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'backup-'));
  const senha = path.join(pasta, 'senha');
  fs.writeFileSync(senha, 'senha-de-teste-do-backup\n', { mode: 0o600 });
  // O banco vem antes dos anexos: com "tar -t | grep -q" e pipefail, isto dava falso "não abriu de volta".
  const arquivo = pacoteCriptografado(pasta, senha, ['./.env', './painel/painel.db', './painel/arquivos']);
  const r = verificar(arquivo, senha);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /abre de volta e tem o banco/);
});

test('backup externo: a conferência recusa senha errada e pacote sem o banco', { skip: !temGpg && 'sem gpg nesta máquina' }, () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'backup-'));
  const senha = path.join(pasta, 'senha');
  fs.writeFileSync(senha, 'senha-certa\n', { mode: 0o600 });
  const arquivo = pacoteCriptografado(pasta, senha, ['./.env', './painel/arquivos']);
  assert.notEqual(verificar(arquivo, senha).status, 0, 'sem painel.db no pacote');

  const outra = path.join(pasta, 'outra');
  fs.writeFileSync(outra, 'senha-errada\n', { mode: 0o600 });
  const bom = pacoteCriptografado(fs.mkdtempSync(path.join(os.tmpdir(), 'backup-')), senha, ['./painel/painel.db']);
  assert.notEqual(verificar(bom, outra).status, 0, 'senha errada');
});
