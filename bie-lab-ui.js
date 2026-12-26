import {LAB_MODULES} from './bie-lab-registry.mjs';
const grid=document.getElementById('modules');
for(const item of LAB_MODULES){
    const link=document.createElement('a');
    link.className='module';link.href='./'+item.href;
    const title=document.createElement('strong');title.textContent=item.title;
    const body=document.createElement('p');body.textContent=item.description;
    const action=document.createElement('span');action.textContent='Abrir mecanismo →';
    link.append(title,body,action);grid.append(link);
}
