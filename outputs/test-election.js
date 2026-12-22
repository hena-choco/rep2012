// Run with: node test-election.js (from outputs/)
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const context={window:{}};vm.createContext(context);vm.runInContext(fs.readFileSync('engine.js','utf8'),context);
const read=n=>JSON.parse(fs.readFileSync(`data/${n}2012.json`,'utf8'));
const data={constituencies:read('constituencies'),proportionalLists:read('proportionalLists'),blocks:read('blocks'),partySupport:read('partySupport')};
const result=context.window.ElectionEngine.run(data,{},{});
const expected={
 '自民党':{smd:237,pr:57,total:294},'民主党':{smd:27,pr:30,total:57},'維新の会':{smd:14,pr:40,total:54},
 '公明党':{smd:9,pr:22,total:31},'みんなの党':{smd:4,pr:14,total:18},'日本未来の党':{smd:2,pr:7,total:9},
 '社民党':{smd:1,pr:1,total:2},'共産党':{smd:0,pr:8,total:8},'新党大地':{smd:0,pr:1,total:1},
 '国民新党':{smd:1,pr:0,total:1},'無所属':{smd:5,pr:0,total:5}
};
for(const [party,seats] of Object.entries(expected)){assert.equal(result.smd[party]||0,seats.smd,`${party} SMD`);assert.equal(result.pr[party]||0,seats.pr,`${party} PR`);assert.equal(result.total[party]||0,seats.total,`${party} total`)}
assert.equal(result.seatCount,480);assert.equal(result.races.length,300);assert.equal(result.blockRows.length,11);
console.log('史実議席再現: 300小選挙区 + 180比例 = 480議席、主要11政党すべて一致');
