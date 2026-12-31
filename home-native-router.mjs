/** Native owner binding: fixed canonical local operator ledger. */
import path from 'node:path';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {createAlertHomeRouter} from './home-router.mjs';
import {createHomeAlertInbox} from './home-alert-inbox.mjs';
import {readGlobalHomeAlertRecords,dismissGlobalHomeIncident} from './notify-core.mjs';
import {nativeHostRoot} from './ssss-store.mjs';
const root=nativeHostRoot;
if(!root||!path.isAbsolute(root))throw Error('Native Present host required');
const {Router}=createRequire(path.join(root,'package.json'))('express');
const {requireAuthenticated}=await import(pathToFileURL(path.join(root,'src/server/auth.mjs')).href);
const inbox=createHomeAlertInbox({readRecords:readGlobalHomeAlertRecords,dismissIncident:dismissGlobalHomeIncident});
export default createAlertHomeRouter({Router,requireAuth:requireAuthenticated,inbox});
