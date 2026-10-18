#!/usr/bin/env -S node --disable-warning=ExperimentalWarning
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { createServer } from './server.js';

serveStdio(() => createServer());
