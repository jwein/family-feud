// Node 22 no longer expands a directory argument, so `node --test tests/`
// resolves this folder like a module and loads this file. Importing each test
// file here keeps that exact command working (plain `node --test` also works).
import './game.test.mjs';
