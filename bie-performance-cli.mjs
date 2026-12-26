import {readFile} from 'node:fs/promises';
import {summarizePerformance,comparePerformance} from './bie-performance.mjs';
const paths=process.argv.slice(2);
if(paths.length<1||paths.length>2)throw Error('Usage: node bie-performance-cli.mjs runner-report.json [later-runner-report.json]');
const reports=await Promise.all(paths.map(async p=>JSON.parse(await readFile(p,'utf8'))));
const result={reports:reports.map(summarizePerformance)};
if(reports.length===2)result.comparison=comparePerformance(...reports);
console.log(JSON.stringify(result,null,2));
