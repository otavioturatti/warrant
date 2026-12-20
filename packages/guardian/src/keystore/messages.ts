/** The keystore's errors in Portuguese (messages.ts adds them to the guardian's own). */

const SHORT_PT: Record<string, string> = {
  dpapi: "o DPAPI do Windows",
  keychain: "o Keychain do macOS",
  "secret-service": "o Secret Service (secret-tool)",
  passphrase: "a senha",
};

export const KEYSTORE_ERRORS_PT: Array<[RegExp, (m: RegExpMatchArray) => string]> = [
  [
    /^no system keystore answers on this computer \((.*)\), and there is no terminal to type a passphrase: stopping, so that the guardian's secret is not written in clear text\. Choose one and run the command again: .*$/,
    (m) =>
      `nenhum cofre de segredos do sistema respondeu neste computador (${m[1]}) e não há terminal para digitar uma senha: parei, para que o segredo do guardião não seja gravado em texto claro. Escolha uma opção e rode o comando de novo: WARRANT_PASSPHRASE_FILE=<arquivo com uma senha> (portátil, qualquer sistema), ou rode o comando num terminal e digite uma senha, ou WARRANT_KEYSTORE=off para manter os arquivos em texto claro (modo 600) de propósito. Veja packages/guardian/README.md.`,
  ],
  [
    /^the secret in (.+) is protected by the system keystore \(([a-z-]+)\) of another system account or another computer: .*$/,
    (m) =>
      `o segredo em ${m[1]} está protegido pelo cofre do sistema (${m[2]}) de outra conta do sistema ou de outro computador: só a conta e o computador que o criaram conseguem abrir, e copiar a pasta não leva essa proteção junto. Rode o comando naquela conta e naquele computador, ou restaure aqui a sua cópia de segurança com npm run guardian -- restore <arquivo> (veja packages/guardian/README.md). Com 2 de 3 guardiões a chave continua funcionando.`,
  ],
  [
    /^the system keystore \(([a-z-]+)\) did not answer \((.*)\)\. The secret in (.+) needs it: run the command again in your own desktop session, with it unlocked, or restore your backup$/,
    (m) => `o cofre do sistema (${m[1]}) não respondeu (${m[2]}). O segredo em ${m[3]} precisa dele: rode o comando de novo na sua própria sessão do computador, com o cofre desbloqueado, ou restaure a sua cópia de segurança`,
  ],
  [/^WARRANT_KEYSTORE must be one of (.+) \(got "(.*)"\)$/, (m) => `WARRANT_KEYSTORE precisa ser um destes: ${m[1]} (veio "${m[2]}")`],
  [/^WARRANT_KEYSTORE=([a-z-]+): .+ is not available on this computer$/, (m) => `WARRANT_KEYSTORE=${m[1]}: ${SHORT_PT[m[1]!] ?? m[1]} não está disponível neste computador`],
  [/^WARRANT_KEYSTORE=off and a passphrase \(WARRANT_PASSPHRASE_FILE or WARRANT_PASSPHRASE\) contradict each other: unset one$/, () => "WARRANT_KEYSTORE=off e uma senha (WARRANT_PASSPHRASE_FILE ou WARRANT_PASSPHRASE) se contradizem: tire uma das duas"],
  [
    /^(.+) is encrypted \(([a-z-]+)\); WARRANT_KEYSTORE=off only applies to a folder in clear text\. To keep the files in clear text, make a backup and restore it into a new folder with WARRANT_KEYSTORE=off$/,
    (m) => `${m[1]} está cifrada (${m[2]}); WARRANT_KEYSTORE=off só vale para uma pasta em texto claro. Para manter os arquivos em texto claro, faça uma cópia de segurança e restaure numa pasta nova com WARRANT_KEYSTORE=off`,
  ],
  [
    /^WARRANT_KEYSTORE=passphrase needs a passphrase: set WARRANT_PASSPHRASE_FILE to a file that holds it \(or WARRANT_PASSPHRASE\), or run the command in a terminal to type one$/,
    () => "WARRANT_KEYSTORE=passphrase precisa de uma senha: defina WARRANT_PASSPHRASE_FILE com o caminho de um arquivo que contenha a senha (ou WARRANT_PASSPHRASE), ou rode o comando num terminal para digitá-la",
  ],
  [/^(.+) is encrypted with a data key that (.+) does not hold \(keystore\.json missing or replaced\): restore your backup$/, (m) => `${m[1]} está cifrado com uma chave de dados que ${m[2]} não tem (keystore.json sumiu ou foi trocado): restaure a sua cópia de segurança`],
  [
    /^(.+) is in clear text, but (.+) is encrypted \(keystore\.json\): this program never writes a secret file there in clear text, .*$/,
    (m) =>
      `${m[1]} está em texto claro, mas ${m[2]} está cifrada (keystore.json): este programa nunca grava ali um arquivo secreto em texto claro, então ele veio de fora (uma cópia posta de volta, outra conta ou programa, ou um arquivo alterado enquanto uma cifragem da pasta estava inacabada). Ele não foi usado nem cifrado de novo. Tire-o de ${m[2]} e rode o comando de novo; se ele guardava a sua parte ou a sua identidade, restaure a sua cópia de segurança (npm run guardian -- restore <arquivo>), ou avise o operador`,
  ],
  [
    /^(.+): the list of an unfinished encryption does not open with its data key \(keystore\.json was changed\)\. Restore your backup, or tell the operator$/,
    (m) => `${m[1]}: a lista de uma cifragem inacabada não abre com a chave de dados dela (keystore.json foi alterado). Restaure a sua cópia de segurança, ou avise o operador`,
  ],
  [/^(.+) does not open with the data key of (.+) \(the file was changed\)$/, (m) => `${m[1]} não abre com a chave de dados de ${m[2]} (o arquivo foi alterado)`],
  [/^(.+): not a keystore file this version reads$/, (m) => `${m[1]}: arquivo do cofre num formato que esta versão não lê`],
  [/^(.+): not valid JSON(?: \(at position (\d+)\))?$/, (m) => `${m[1]}: não é um JSON válido${m[2] === undefined ? "" : ` (na posição ${m[2]})`}`],
  [/^no passphrase was set after three tries; nothing was written$/, () => "nenhuma senha foi criada em três tentativas; nada foi gravado"],
  [/^cancelled at the passphrase prompt$/, () => "cancelado na pergunta da senha"],
  [/^(backup|restore) needs a file name: npm run guardian -- \w+ <file>$/, (m) => `${m[1]} precisa do nome de um arquivo: npm run guardian -- ${m[1]} <arquivo>`],
  [/^backup: (.+) already exists; choose a new file name$/, (m) => `backup: ${m[1]} já existe; escolha outro nome de arquivo`],
  [/^backup: no guardian identity in (.+)$/, (m) => `backup: não há identidade de guardião em ${m[1]}`],
  [/^backup needs a passphrase: run it in a terminal to type one, or set WARRANT_BACKUP_PASSPHRASE_FILE to a file that holds it$/, () => "backup precisa de uma senha: rode num terminal para digitá-la, ou defina WARRANT_BACKUP_PASSPHRASE_FILE com o caminho de um arquivo que contenha a senha"],
  [/^restore needs the backup's passphrase: run it in a terminal to type it, or set WARRANT_BACKUP_PASSPHRASE_FILE to a file that holds it$/, () => "restore precisa da senha da cópia de segurança: rode num terminal para digitá-la, ou defina WARRANT_BACKUP_PASSPHRASE_FILE com o caminho de um arquivo que contenha a senha"],
  [/^restore: (.+) is not a Warrant backup$/, (m) => `restore: ${m[1]} não é uma cópia de segurança do Warrant`],
  [/^restore: (.+) holds an entry this version does not restore: (.+)$/, (m) => `restore: ${m[1]} tem uma entrada que esta versão não restaura: ${m[2]}`],
  [/^restore: (.+) already holds the guardian identity (\S+); the backup holds (\S+)\. Restore into another folder \(WARRANT_HOME\) or move this one away first$/, (m) => `restore: ${m[1]} já tem a identidade de guardião ${m[2]}; a cópia de segurança é de ${m[3]}. Restaure em outra pasta (WARRANT_HOME) ou tire esta do lugar antes`],
  [/^WARRANT_BACKUP_PASSPHRASE_FILE: cannot read (.+)$/, (m) => `WARRANT_BACKUP_PASSPHRASE_FILE: não consegui ler ${m[1]}`],
  [/^the passphrase in WARRANT_BACKUP_PASSPHRASE_FILE is shorter than 8 characters$/, () => "a senha em WARRANT_BACKUP_PASSPHRASE_FILE tem menos de 8 caracteres"],
];
