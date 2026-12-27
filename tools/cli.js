#!/usr/bin/env node
'use strict';
// Command-line entry for the Laconic tools, installed as the `laconic-spec` command.
//
// Usage:
//   laconic-spec lint [--json] [--strict] [file ...]   run tools/lint.js
//   laconic-spec count [--check | --write | --words | FILE ...]   run tools/count.js
//   laconic-spec pack FILE [--model M] [--out DIR] ...   run tools/pack.js
//   laconic-spec help [lint | count | pack]
//   laconic-spec version
//
// Each subcommand passes the rest of its arguments to the tool unchanged, and the tool sets the exit
// code: 0 clean, 1 findings or a failed check, 2 a usage or input error. An unknown command exits 2.
// The linter loads no package. The counter loads the tokenizer packages, which are optional
// peer dependencies; without them it exits 2 with the install command. pack needs files that only a
// clone of the repo holds; without them it exits 2 and says so.

const path = require('path');

// The name usage lines show: the installed command, or the script path when run with node.
function programName(argv1 = process.argv[1]) {
  const base = path.basename(argv1 || '');
  return base === 'cli.js' || base === '' ? 'node tools/cli.js' : base;
}

function usage(prog) {
  return [
    `usage: ${prog} lint [--json] [--strict] [file ...]`,
    `       ${prog} count [--check | --write | --words | FILE ...]`,
    `       ${prog} pack FILE [--model M] [--out DIR] ...`,
    `       ${prog} help [lint | count | pack]`,
    `       ${prog} version`,
    'lint checks a text against the Laconic rules a script can test, and reads stdin when no file is given.',
    'count prints the token count of each file on 3 tokenizers. Its other modes need a clone of the repo.',
    'pack turns a document into Claude message content, as images when that saves room. It needs a clone of the repo.',
  ].join('\n');
}

// pack is not among the files of the npm package, so it is looked up when asked for and not before.
function pack(rest, prog) {
  let tool;
  try {
    tool = require(path.join(__dirname, 'pack.js'));
  } catch (e) {
    if (e.code !== 'MODULE_NOT_FOUND') throw e;
    console.error(`${prog} pack needs a clone of the repo: git clone https://github.com/qdev-chris/laconic-prompt-study`);
    process.exitCode = 2;
    return;
  }
  process.exitCode = tool.main(rest, `${prog} pack`);
}

// args: the command-line arguments after the program name.
function main(args = process.argv.slice(2), prog = programName()) {
  const [command, ...rest] = args;
  switch (command) {
    case 'lint':
      return require('./lint.js').main(rest, `${prog} lint`);
    case 'count':
      return require('./count.js').main(rest, `${prog} count`);
    case 'pack':
      return pack(rest, prog);
    case 'version':
    case '--version':
    case '-v':
      console.log(require('../package.json').version);
      return;
    case 'help':
    case '--help':
    case '-h':
      if (rest[0] === 'lint' || rest[0] === 'count' || rest[0] === 'pack') return main([rest[0], '--help'], prog);
      if (rest.length) {
        console.error(usage(prog));
        process.exitCode = 2;
        return;
      }
      console.log(usage(prog));
      return;
    default:
      if (command !== undefined) console.error(`unknown command: ${command}`);
      console.error(usage(prog));
      process.exitCode = 2;
  }
}

module.exports = { main, programName };

if (require.main === module) main();
