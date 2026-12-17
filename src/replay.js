import {step,setMonsterLevel} from './sim.js';

// At most 21 checkpoints and 1,260 input words, kept solely on this page.
// A checkpoint precedes its inputs. Entering review never changes the live
// run, its time, its ticket or any score that has been submitted.
export function createRecorder(){
  const blocks=[];
  function before(s,mask){
    if(!blocks.length||s.tick%60===0){
      blocks.push({start:structuredClone(s),words:[]});
      if(blocks.length>21)blocks.shift();
    }
    blocks.at(-1).words.push(mask|(s.level<<8)|((s.level?s.monsterLevel:0)<<12));
  }
  function watch(){
    const s=structuredClone(blocks[0].start);
    const inputs=blocks.flatMap(b=>b.words);
    const start=s.tick,stop=start+inputs.length;
    let cursor=0;
    function advance(){
      if(s.dead||cursor>=inputs.length)return false;
      const word=inputs[cursor++];
      s.level=word>>>8&15;
      if(s.level&&s.monsterLevel!==word>>>12)setMonsterLevel(s,word>>>12);
      step(s,word&255);
      return true;
    }
    return {s,advance,start,stop};
  }
  return {before,watch};
}
