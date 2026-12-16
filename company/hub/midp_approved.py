"""Live MIDP exports using the approved SAPAC/MACE layout, without source macros."""
import base64
import io
import json
import re
import zipfile
from pathlib import Path
from .midp_export import consolidated_data, esc, letter, NS, REL

LAYOUT=json.loads(Path(__file__).with_name('midp-approved-layout.json').read_text(encoding='utf8'))
INCOMING=json.loads(Path(__file__).with_name('midp-scope.json').read_text(encoding='utf8'))
MODES=('combined','original','additional')

def selected_rows(snapshot,selection):
    if 'rowIds' not in selection:return snapshot['entries']
    ids=selection['rowIds']
    if not isinstance(ids,list) or not ids or len(ids)>50000 or any(not isinstance(i,str) or not i or len(i)>512 for i in ids):raise ValueError('Choose a valid MIDP selection.')
    if not selection.get('generation') or selection['generation']!=snapshot['generation']:raise ValueError('The TIDPs have changed. Refresh the dashboard and export again.')
    ids=set(ids);rows=[r for r in snapshot['entries'] if r['id'] in ids]
    if len(rows)!=len(ids):raise ValueError('Some selected deliverables are no longer available. Refresh and export again.')
    return rows

def stage(entry):
    value=str(entry.get('projectStage') or '').strip()
    if value:return value.zfill(2) if value.isdigit() else value
    parts=entry.get('name','').split('-')
    return parts[4] if len(parts)>4 else 'XX'

def scope_rows(entries,mode='combined'):
    if mode not in MODES:raise ValueError('Choose Combined, Original or Additional scope.')
    def additional(e):
        asset=e.get('scopeId');s=stage(e)
        return (s=='42' and asset in INCOMING['RIBA 4']) or (s=='32' and (asset in INCOMING['RIBA 3'] or asset=='Island-EW-UTL'))
    return entries if mode=='combined' else [e for e in entries if additional(e)==(mode=='additional')]

def filename(mode='combined'):
    if mode not in MODES:raise ValueError('Invalid MIDP scope.')
    return 'M1-FXX-SAP-XXX-XX-GB001-MDP-XX-000001'+{'combined':'','original':'_Original_Scope','additional':'_Additional_Scope'}[mode]+'.xlsx'

def cell(value,c,r,style=0,formula=None):
    if formula is not None:body=f'><f>{esc(formula)}</f><v>{value}</v>'
    elif isinstance(value,(int,float)):body=f'><v>{value}</v>'
    elif value is None or value=='':body='>'
    else:body=f' t="inlineStr"><is><t xml:space="preserve">{esc(value)}</t></is>'
    return f'<c r="{letter(c)}{r}" s="{style}">{body[1:]}</c>' if body.startswith('>') else f'<c r="{letter(c)}{r}" s="{style}"{body}</c>'

def merges(refs):return '<mergeCells count="'+str(len(refs))+'">'+''.join('<mergeCell ref="'+r+'"/>' for r in refs)+'</mergeCells>'

def export_approved(records,entries):
    if not entries:raise ValueError('No deliverables match this export.')
    templates={a['tab']:a for a in LAYOUT['assets']}
    def tab_for(record,e):
        name=record['source']['name']
        if re.search(r'_TIDP_(?:ATM_)?GEN\.xlsx$',name,re.I):return 'GEN'
        parts=name.split('-');tab=('Subsea' if e.get('scopeId','').startswith('Subsea-') else parts[1])+'-SAP-'+parts[3]
        return tab if tab in templates else e.get('scopeId')
    assets,_=consolidated_data(records,entries,tab_for)
    order=list(templates)
    assets.sort(key=lambda a:order.index(a['tab']) if a['tab'] in order else -1)
    sheets=[]
    for asset in assets:
        t=dict(templates.get(asset['tab'],LAYOUT['assets'][0]));groups={};ranges=[];rows=[];refs=list(t['merges']);n=8
        if asset['tab'] not in templates:
            first=asset['rows'][0]['entry'];t.update(codes=first.get('scopeAsset',asset['tab']),asset=first.get('scopeName',asset['tab']),region={'102':'Island','121':'Mainland'}.get(first.get('actualParcel'),'General'))
            t['xml']=re.sub(r'(<c\b[^>]*r="Y2"[^>]*>)[\s\S]*?</c>',lambda m:m[1]+'<is><t>'+esc(t['codes'])+'\nSAPAC</t></is></c>',t['xml'])
        for item in asset['rows']:
            e=item['entry'];key=(e.get('sheet') or e.get('discipline') or 'GEN',stage(e));groups.setdefault(key,[]).append(item)
        for (disc,s),items in sorted(groups.items(),key=lambda g:(g[0][0],LAYOUT['stages'].index(g[0][1]) if g[0][1] in LAYOUT['stages'] else 99)):
            rows.append(f'<row r="{n}" ht="23" customHeight="1">'+cell('DISCIPLINE: '+disc+' | '+LAYOUT['stageLabels'].get(s,s),0,n,t['groupStyle'])+'</row>');refs.append(f'A{n}:BE{n}');n+=1;lo=n
            for item in items:
                rows.append(f'<row r="{n}" ht="33" customHeight="1" outlineLevel="1">'+''.join(cell(v,c,n,t['bodyStyles'].get(letter(c),0)) for c,v in enumerate(item['values']))+'</row>');n+=1
            ranges.append(dict(disc=disc,stage=s,lo=lo,hi=n-1,count=len(items)))
        sheets.append(dict(name=asset['tab'],end=n-1,xml=t['xml'].replace('{{ROWS}}',''.join(rows)).replace('{{MERGES}}',merges(refs)).replace('{{END}}',str(n-1)),rels=t['rels'],ranges=ranges,meta=t))
    matrix=matrix_sheet(sheets);sheets.insert(0,matrix)
    parts=dict(LAYOUT['parts']);parts.update({k:base64.b64decode(v) for k,v in LAYOUT['binary'].items()})
    for i,s in enumerate(sheets,1):
        parts[f'xl/worksheets/sheet{i}.xml']=s['xml']
        if s.get('rels'):parts[f'xl/worksheets/_rels/sheet{i}.xml.rels']=s['rels']
    names=[]
    for i,s in enumerate(sheets):
        q="'"+s['name'].replace("'","''")+"'!"
        names.append(f'<definedName name="_xlnm.Print_Area" localSheetId="{i}">'+esc(q+'$A$1:$'+('BE' if i else s['lastCol'])+'$'+str(s['end']))+'</definedName>')
        if i:names.append(f'<definedName name="_xlnm.Print_Titles" localSheetId="{i}">'+esc(q+'$1:$7')+'</definedName>')
    parts['xl/workbook.xml']=f'<workbook xmlns="{NS}" xmlns:r="{REL}"><bookViews><workbookView/></bookViews><sheets>'+''.join(f'<sheet name="{esc(s["name"])}" sheetId="{i}" r:id="rId{i}"/>' for i,s in enumerate(sheets,1))+'</sheets><definedNames>'+''.join(names)+'</definedNames><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>'
    package='http://schemas.openxmlformats.org/package/2006/relationships'
    parts['xl/_rels/workbook.xml.rels']=f'<Relationships xmlns="{package}">'+''.join(f'<Relationship Id="rId{i}" Type="{REL}/worksheet" Target="worksheets/sheet{i}.xml"/>' for i in range(1,len(sheets)+1))+f'<Relationship Id="styles" Type="{REL}/styles" Target="styles.xml"/><Relationship Id="theme" Type="{REL}/theme" Target="theme/theme1.xml"/></Relationships>'
    parts['_rels/.rels']=f'<Relationships xmlns="{package}"><Relationship Id="workbook" Type="{REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>'
    parts['[Content_Types].xml']='<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>'+''.join(LAYOUT['contentTypes'])+''.join(f'<Override PartName="/xl/worksheets/sheet{i}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' for i in range(1,len(sheets)+1))+'</Types>'
    out=io.BytesIO()
    with zipfile.ZipFile(out,'w',zipfile.ZIP_DEFLATED,compresslevel=1) as z:
        for path,value in parts.items():z.writestr(path,value)
    return out.getvalue()

def matrix_sheet(assets):
    stages=list(LAYOUT['stages']);disciplines=sorted({r['disc'] for a in assets for r in a['ranges']})
    for a in assets:
        for r in a['ranges']:
            if r['stage'] not in stages:stages.append(r['stage'])
    rows=[];refs=[];n=1
    def emit(values,kind='body',formulas=None):
        nonlocal n
        styles=LAYOUT['matrix']['styles'][('odd' if n%2 else 'even') if kind=='body' else kind]
        rows.append(f'<row r="{n}" ht="{30 if kind=="title" else 27 if kind=="total" else 32}" customHeight="1">'+''.join(cell(v,c,n,styles.get(letter(c),styles.get('D',0)),(formulas or {}).get(c)) for c,v in enumerate(values))+'</row>');n+=1
    def block(title,cols,s=None):
        nonlocal n
        width=len(cols)+4;refs.append(f'A{n}:{letter(width-1)}{n}');emit([title],'title');emit(['Region','Asset codes','Asset',*cols,'Total'],'header');first=n;totals=[0]*len(cols)
        for a in assets:
            counts=[];formulas={};q="'"+a['name'].replace("'","''")+"'!"
            for i,col in enumerate(cols):
                rs=[r for r in a['ranges'] if r['stage']==(s or stages[i]) and (s is None or r['disc']==col)]
                count=sum(r['count'] for r in rs);counts.append(count);totals[i]+=count
                formulas[i+3]='+'.join(f'COUNTA({q}A{r["lo"]}:A{r["hi"]})' for r in rs) or '0'
            formulas[width-1]=f'SUM(D{n}:{letter(width-2)}{n})';emit([a['meta']['region'],a['meta']['codes'],a['meta']['asset'],*counts,sum(counts)],formulas=formulas)
        emit(['Total','','',*totals,sum(totals)],'total',{i+3:f'SUM({letter(i+3)}{first}:{letter(i+3)}{n-1})' for i in range(len(cols)+1)});n+=2
    block('Total deliverables',[LAYOUT['stageLabels'].get(s,s) for s in stages])
    for s in stages:block(LAYOUT['stageLabels'].get(s,s),disciplines,s)
    last=letter(3+max(len(stages),len(disciplines)))
    columns='<cols><col min="1" max="1" width="14" customWidth="1"/><col min="2" max="2" width="22" customWidth="1"/><col min="3" max="3" width="55" customWidth="1"/><col min="4" max="'+str(4+max(len(stages),len(disciplines)))+'" width="12" customWidth="1"/></cols>'
    xml=f'<worksheet xmlns="{NS}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:{last}{n-3}"/><sheetViews><sheetView showGridLines="0" workbookViewId="0"><pane xSplit="3" topLeftCell="D1" activePane="topRight" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/>'+columns+'<sheetData>'+''.join(rows)+'</sheetData>'+merges(refs)+LAYOUT['matrix']['pageMargins']+'<pageSetup paperSize="8" orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>'
    return dict(name='RIBA Matrices',end=n-3,lastCol=last,xml=xml)
