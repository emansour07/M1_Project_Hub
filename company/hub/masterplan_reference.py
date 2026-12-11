"""Reviewed drawing reference for a new company-hosted installation."""
import base64
import json
from functools import lru_cache
from pathlib import Path
from .companies import assignment

@lru_cache(maxsize=1)
def snapshot():
    return json.loads((Path(__file__).resolve().parents[2] / 'reference/masterplans/drawing-snapshot.json').read_text(encoding='utf8'))

def plans(assets,entries,companies,scores):
    result=[]
    for source in snapshot()['plans']:
        rows=[]
        for pin in source['assets']:
            asset=next((a for a in assets if a['id']==pin['id']),None)
            if not asset: continue
            items=[e for e in entries if e.get('scopeId')==asset['id']]
            rows.append({**pin,**assignment(asset,companies),'assetId':asset['id'],'name':asset['name'],'code':asset.get('proposed') or asset['code'],
                'contextOnly':asset.get('contextOnly',False),'phases':sorted({e['projectStage'] for e in items if e.get('projectStage')}),
                'models':sum(e.get('category')=='Models' for e in items),'drawings':sum(e.get('category')=='Drawings' for e in items),
                'completeness':scores.get(asset['id'],{}).get('percentage')})
        result.append({**{k:v for k,v in source.items() if k not in {'image','assets'}},'assets':rows,
            'image':'/api/masterplans/reference/'+source['zone']+'/image',
            'unplaced':[{'code':a.get('proposed') or a['code'],'name':a['name']} for a in assets if a.get('zone')==source['zone'] and not a.get('contextOnly') and not a['code'].startswith('EW-') and not any(r['id']==a['id'] for r in rows)],
            'wideScope':[{'name':a['name'],'approval':scores.get(a['id'])} for a in assets if a.get('zone')==source['zone'] and a['code'].startswith('EW-')]})
    return result

def image(zone):
    source=next((p for p in snapshot()['plans'] if p['zone']==zone),None)
    return base64.b64decode(source['image'].split(',')[1]) if source else None
