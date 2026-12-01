"""Owner-published external logs; source Excel files remain read-only."""
import csv
import io
import json
import re
import time
import zipfile
from pathlib import Path
NEW_ASSET_CODES=json.loads(Path(__file__).with_name("asset-code-policy.json").read_text())
def confirmed_scope(scope):
    return [{**a,"aliases":list(dict.fromkeys(str(v).upper() for v in [*a.get("aliases",[]),a.get("code"),a.get("proposed"),NEW_ASSET_CODES.get(a["id"])] if v))} for a in scope]
from datetime import date, datetime, timezone, timedelta
from django.db import transaction
from django.http import JsonResponse, HttpResponse
from django.shortcuts import render, redirect
from django.views.decorators.csrf import ensure_csrf_cookie
from django.views.decorators.http import require_GET
from openpyxl import load_workbook
from .models import Snapshot

STAGES={'arxSapac':'ARX → SAPAC','sapacMace':'SAPAC → MACE'}
FIELDS='name title date reference status workflowStatus workflowName revision'.split()
def text(v):return '' if v is None else str(v).strip()
def numbers(v):
    s=re.sub(r'\s*-\s*','-',re.sub('[–—−_]','-',text(v).upper()))
    out=[]
    for n in re.findall(r'(?:^|[^A-Z0-9])((?:M1-)(?:[A-Z0-9]+-){7}\d{1,6})(?![A-Z0-9])',s):
        p=n.split('-');p[4]=p[4].zfill(2) if p[4].isdigit() else p[4];p[8]=p[8].zfill(6);out.append('-'.join(p))
    return list(dict.fromkeys(out))

def key(v):
    ns=numbers(v)
    return ns[0] if len(ns)==1 else re.sub(r'[-_]R\d{1,3}$','',re.sub(r'\.(PDF|RVT|IFC|NWC|NWD|DWFX|DWG|DXF|DGN|DOCX?|XLSX?)$','',re.split(r'[/\\]',text(v))[-1].upper()))

def is_bound_package(value):
    return not numbers(value) and bool(re.search(r'(?:^|[\s_-])BIND(?:ER|ERS|ING|INGS)?(?:[\s_.-]|$)',re.split(r'[/\\]',text(value))[-1],re.I))

def is_supporting_attachment(value):
    name=re.split(r'[/\\]',text(value))[-1]
    return not numbers(name) and bool(re.search(r'^(?:M1[-_]MAC[-_]ALL[-_]CHK[-_]BIM[-_]0015)(?:[-_.\s]|$)|^CRS(?:[-_.\s]|$)',name,re.I))

EXCLUDED_WORKFLOWS=["DC1 (DCP) - Design Drawings (RIBA 3) Electrical workflow - Araner","DC1 (DCP) - Design Drawings (RIBA 3) Mechanical workflow - Araner"]
def is_excluded_workflow(value):
    def normalized(v):return re.sub(r'\s*([()-])\s*',r'\1',re.sub(r'\s+',' ',re.sub('[–—−]','-',text(v).upper())))
    return any(normalized(value)==normalized(w) for w in EXCLUDED_WORKFLOWS)
def is_supplementary_federation(value):
    return any(n.split('-')[5:7]==['BM100','BFM'] for n in numbers(value))

def mappings(value=None):
    value=[] if value is None else value
    if not isinstance(value,list) or len(value)>2000:raise ValueError('Use at most 2,000 saved document matches.')
    seen=set();out=[]
    for r in value:
        if not isinstance(r,dict):raise ValueError('Invalid saved match.')
        source=key(r.get('source'));target=key(r.get('target'))
        if not source or not target or len(source)>500 or len(target)>500 or len(numbers(r.get('source')))>1 or len(numbers(r.get('target')))>1 or source in seen:raise ValueError('Each saved match needs one distinct source and one target document number.')
        description=text(r.get('targetDescription'))
        if len(description)>500:raise ValueError('Expected title must be at most 500 characters.')
        seen.add(source);out.append(dict(source=source,target=target,**({'targetDescription':description} if description else {})))
    return out

def identity_keys(v,scope):
    ns=numbers(v)
    if not ns:return [key(v)]
    out=[]
    for n in ns:
        p=n.split('-');assets=[a for a in scope if p[3] in a.get('aliases',[a.get('code'),a.get('proposed')]) and (p[1] in ['FXX','XXX','YYY','ZZZ'] or a.get('parcel')==p[1])]
        if len(assets)>1:continue
        if len(assets)==1:p[1]=assets[0]['parcel'];p[3]='@'+assets[0]['id']
        if p[2]=='ARX':p[2]='SAP'
        if p[6]=='PDF':p[6]='DWG'
        out.append('-'.join(p))
    return out

def resolver(entries,scope):
    scope=confirmed_scope(scope)
    exact={};aliases={};loose={};legacy={}
    def add(index,k,e):
        values=index.setdefault(k,[])
        if not any(c['id']==e['id'] for c in values):values.append(e)
    prior_codes={'Mainland-EW-UTL':['XXX'],'Mainland-EW-ROD':['XXX'],'Mainland-EW-LAN':['XXX'],'Island-EW-GRD':['YYY'],'Island-EW-ROD':['XXX'],'Island-EW-LAN':['XXX'],'Island-EW-UTL':['XXX']}
    def legacy_codes(e,k):
        return {'BM001':['ROD'],'RD608':['XXX'],'CV601':['YYY'],'GR602':['YYY'],'GR603':['YYY'],'GEXXX':['YYY'],'GS902':['YYY']}.get(k.split('-')[5],[]) if e.get('scopeId')=='Mainland-EW-GRD' else prior_codes.get(e.get('scopeId'),[])
    def literal_key(value):
        p=value.split('-')
        if len(p)>6:
            if p[2]=='ARX':p[2]='SAP'
            if p[6]=='PDF':p[6]='DWG'
        return '-'.join(p)
    for e in entries:
        for k in numbers(e['name']):
            for code in legacy_codes(e,k):
                p=k.split('-');p[3]=code;add(legacy,literal_key('-'.join(p)),e)
                if p[1] in ['102','121']:p[1]='FXX';add(legacy,literal_key('-'.join(p)),e)
        for k in numbers(e['name']) or [key(e['name'])]:add(exact,k,e)
        for k in identity_keys(e['name'],scope):
            add(aliases,k,e);p=k.split('-')
            if p[0]=='M1':p[1]='*';add(loose,'-'.join(p),e)
    def resolve(value):
        found={}
        for k in numbers(value) or [key(value)]:
            historical=legacy.get(literal_key(k),[])
            candidates=exact.get(k,[])+historical;reason='Previous TIDP asset code' if historical else 'Document number'
            if not candidates:
                canonical=identity_keys(k,scope);candidates=[e for x in canonical for e in aliases.get(x,[])];reason='Known code aliases'
                if not candidates and len(k.split('-'))>1 and k.split('-')[1]=='FXX':
                    candidates=[e for x in canonical for e in loose.get('-'.join([x.split('-')[0],'*',*x.split('-')[2:]]),[])];reason='Previous parcel code'
                if not candidates and len(k.split('-'))>1:
                    candidates=[e for x in canonical for e in loose.get('-'.join([x.split('-')[0],'*',*x.split('-')[2:]]),[]) if len(key(e['name']).split('-'))>1 and key(e['name']).split('-')[1]=='FXX' and (not e.get('actualParcel') or e['actualParcel']==k.split('-')[1])];reason='Previous MIDP parcel code'
            for e in candidates:found[e['id']]={**e,'matchReason':reason}
        return list(found.values())
    return resolve

def suggestions(entries,value,scope):
    scope=confirmed_scope(scope)
    def stem(k):return '-'.join(k.split('-')[:-1]) if k.startswith('M1-') and len(k.split('-'))>=9 else None
    targets={stem(k) for k in identity_keys(value,scope)}-{None}
    if not targets:return []
    return [{**{k:e.get(k) for k in ['id','name','description','discipline','sheet','row']},'asset':e.get('scopeId'),'reason':'Same naming fields, different document number; confirm identity'} for e in entries if any(stem(k) in targets for k in identity_keys(e['name'],scope))][:20]

def scope_rows():
    record=Snapshot.objects.filter(key='knowledge').first()
    return (record.data.get('scope') or {}).get('rows',[]) if record else []

def day(v):
    if v is None or v=='':return None
    try:return date.fromisoformat(str(v)).isoformat()
    except (ValueError,TypeError):raise ValueError('Use valid submission dates.')
def validate(data):
    if not isinstance(data,dict) or data.get('stage') not in STAGES or not isinstance(data.get('rows'),list) or not 0<len(data['rows'])<=15000:raise ValueError('Choose a stage and a non-empty log with up to 15,000 entries.')
    asof=day(data.get('asOf'));source=text(data.get('source'))
    if not asof or asof>datetime.now(timezone(timedelta(hours=4))).date().isoformat() or not source or len(source)>250:raise ValueError('Confirm the log date and filename.')
    rows=[];seen=set();void=duplicate=missing=0
    for raw in data['rows']:
        if not isinstance(raw,dict):raise ValueError('Invalid log entry.')
        r={k:day(raw.get(k)) if k=='date' else text(raw.get(k)) for k in FIELDS};r['sourceRow']=raw.get('sourceRow') if isinstance(raw.get('sourceRow'),int) else len(rows)+1
        if not r['name'] or any(isinstance(v,str) and len(v)>500 for v in r.values()):raise ValueError('Invalid document fields.')
        if re.search(r'\bVOID(?:ED)?\b',r['workflowStatus'],re.I):void+=1;continue
        if not r['date']:missing+=1
        elif r['date']>asof:raise ValueError('Submission date is after the log date: '+r['name'])
        identity=tuple(r[k].upper() if k=='name' else r[k] for k in ['name','date','reference','revision','status','workflowStatus','title','workflowName'])
        if identity in seen:duplicate+=1;continue
        seen.add(identity);rows.append(r)
    if not rows:raise ValueError('No non-void documents found. The saved log is unchanged.')
    result=dict(stage=data['stage'],source=source,asOf=asof,basis='latest',rows=rows,mappings=mappings(data.get('mappings')),voidCount=void,duplicateCount=duplicate,missingDates=missing)
    if len(json.dumps(result,ensure_ascii=False,separators=(',',':')).encode())>1700000:raise ValueError('The normalized log exceeds 1.7 MB.')
    return result
def match(entries,report,scope=None,include_suggestions=False):
    scope=confirmed_scope(scope or []);resolve=resolver(entries,scope);rules={key(r['source']):r for r in report.get('mappings',[])};groups={};unmatched=[];ambiguous=[]
    for r in report.get('rows',[]):
        if is_bound_package(r['name']) or is_supporting_attachment(r['name']) or is_supplementary_federation(r['name']) or is_excluded_workflow(r.get('workflowName')):continue
        override=rules.get(key(r['name']))
        if not override:
            keys=set(identity_keys(r['name'],scope));targets={json.dumps(rule,sort_keys=True) for source,rule in rules.items() if keys.intersection(identity_keys(source,scope))}
            if len(targets)==1:override=json.loads(next(iter(targets)))
        found=resolve(override['target']) if override else list({e['id']:e for v in [r['name'],r.get('title','')] if v for e in resolve(v)}.values())
        if override and override.get('targetDescription') and len(found)==1 and re.sub(r'[^A-Z0-9]','',text(found[0].get('description')).upper())!=re.sub(r'[^A-Z0-9]','',override['targetDescription'].upper()):
            unmatched.append({**r,'reason':'Saved target title changed; verify the mapping again','suggestions':[]});continue
        if not found:unmatched.append({**r,'reason':'Saved target no longer matches the MIDP' if override else 'No matching document number in the current MIDP','suggestions':suggestions(entries,r['name'],scope) if include_suggestions and not override else []});continue
        if len(found)!=1:ambiguous.append({**r,'reason':'More than one MIDP deliverable matches','candidates':[{k:c.get(k) for k in ['id','name','sheet','row','discipline']}|{'asset':c.get('scopeId')} for c in found]});continue
        groups.setdefault(found[0]['id'],[]).append({**r,'matchReason':'Owner-saved match' if override else found[0]['matchReason']})
    byid={}
    for ident,rows in groups.items():
        dates=sorted(r['date'] for r in rows if r.get('date'));last=dates[-1] if dates else None;latest=[r for r in rows if r.get('date')==last];events={}
        for r in rows:
            if not r.get('date'):continue
            e=events.setdefault((r['date'],r.get('reference') or r.get('revision')),dict(date=r['date'],reference=r.get('reference',''),revisions=[],statuses=[]))
            for singular,plural in [('revision','revisions'),('status','statuses')]:
                if r.get(singular) and r[singular] not in e[plural]:e[plural].append(r[singular])
        byid[ident]=dict(matchReasons=list(dict.fromkeys(r['matchReason'] for r in rows)),sourceNames=list(dict.fromkeys(r['name'] for r in rows)),first=dates[0] if dates else None,latest=last,date=last,status=' / '.join(dict.fromkeys(r['status'] for r in latest if r.get('status'))),references=', '.join(dict.fromkeys(r['reference'] for r in latest if r.get('reference'))),history=sorted(events.values(),key=lambda r:(r['date'],r['reference'])),entries=len(rows))
    names={e['id']:e['name'] for e in entries}
    return dict(byId=byid,matched=len(byid),unmatched=unmatched,ambiguous=ambiguous,matchedRows=[{**r,'midpId':ident,'midpName':names.get(ident,'')} for ident,rs in groups.items() for r in rs])
def reports():return [s.data for s in Snapshot.objects.filter(key__in=['submissions/'+k for k in STAGES]).order_by('key') if s.data.get('stage') in STAGES]
def submission_quantity_key(r):
    p=key(r.get('name')).split('-')
    if len(p)==9 and p[0]=='M1':
        if p[6]=='PDF':p[6]='DWG'
        if re.fullmatch(r'BM\d+',p[5]) and p[6] in ['BGM','BNM']:p[6]='BNM'
    return 'midp:'+str(r['midpId']) if r.get('midpId') else 'number:'+'-'.join(p)

def submission_quantities(rows):
    allkeys=set();mapped=set();unmapped=set()
    for r in rows:
        k=r.get('deliverableKey') or submission_quantity_key(r);allkeys.add(k)
        (mapped if r.get('kind')=='Mapped' else unmapped).add(k)
    return dict(total=len(allkeys),mapped=len(mapped),unmapped=len(unmapped))

def submission_gap_details(report,matched):
    if not report or report.get('stage')!='arxSapac':return None
    fields=['name','title','date','reference','workflowName','revision','status','sourceRow','midpName']
    def row(r,kind):return {**{k:r.get(k) for k in fields},'kind':kind,'reason':r.get('reason') or r.get('matchReason',''),'deliverableKey':submission_quantity_key(r),'workflowKey':'id:'+str(r['reference']) if r.get('reference') else 'name:'+(r.get('workflowName') or 'Not provided')}
    rows=[row(r,kind) for kind,rs in [('Not in the MIDP',matched['unmatched']),('More than one match',matched['ambiguous'])] for r in rs]
    mappedrows=[row(r,'Mapped') for r in matched.get('matchedRows',[])];allrows=mappedrows+rows;groups={}
    for r in allrows:groups.setdefault(r['workflowKey'],[]).append(r)
    counts={k:submission_quantities(rs) for k,rs in groups.items()}
    for r in allrows:r['workflowCounts']=counts[r['workflowKey']]
    return dict(stage='arxSapac',source=report.get('source'),asOf=report.get('asOf'),total=len(report['rows']),rows=rows,mappedRows=mappedrows,quantities=submission_quantities(allrows))

def attach(snapshot):
    entries=snapshot.get('entries',[]);scope=scope_rows();joined=[(r,match(entries,r,scope)) for r in reports()];internal=Snapshot.objects.filter(key='snapshot').first();reviews=(internal.data.get('current') or internal.data).get('reviews',[]) if internal else [];internalrows=[]
    for r in reviews:
        if re.search(r'\bVOID(?:ED)?\b',r.get('status',''),re.I):continue
        created=r.get('created');created=datetime.fromtimestamp(created/1000,timezone(timedelta(hours=3))).date().isoformat() if isinstance(created,(int,float)) else None
        internalrows.extend(dict(name=f['name'],date=created,reference=r['id'],revision=f.get('version',''),status=f.get('status',''),workflowName=r.get('workflowName') or (r.get('workflow') or {}).get('name') or r.get('name','')) for f in r.get('files',[]))
    internalmatch=match(entries,{'rows':internalrows},scope)['byId'];out=[]
    for e in entries:
        submissions={r['stage']:m['byId'][e['id']] for r,m in joined if e['id'] in m['byId']}
        out.append({**e,'submissions':submissions,'internalSubmission':internalmatch.get(e['id']),**{k+'Date':v['date'] for k,v in submissions.items()}})
    return {**snapshot,'entries':out,'submissionGaps':next((submission_gap_details(r,m) for r,m in joined if r['stage']=='arxSapac'),None),'submissionLogs':[{**{k:r.get(k) for k in ['stage','source','asOf','basis','revision','updatedAt']},'matched':m['matched'],'unmatched':len(m['unmatched']),'ambiguous':len(m['ambiguous'])} for r,m in joined]}
@ensure_csrf_cookie
@require_GET
def workspace(req):return render(req,'hub/submissions.html') if req.user.is_authenticated and req.user.is_superuser else redirect('/admin/login/?next=/admin/submissions')
def api(req,action):
    if not(req.user.is_authenticated and req.user.is_superuser):return JsonResponse({'error':'Owner access required.'},status=403)
    if action=='workspace' and req.method=='GET':return JsonResponse({'stages':STAGES,'reports':[{**{k:v for k,v in r.items() if k!='rows'},'count':len(r['rows'])} for r in reports()]})
    if action=='search' and req.method=='GET':
        midp=Snapshot.objects.filter(key='midp').first();words=text(req.GET.get('q')).upper().split();es=midp.data.get('entries',[]) if midp else []
        found=[e for e in es if words and all(w in ' '.join(text(e.get(k)) for k in ['name','description','scopeId','discipline']).upper() for w in words)][:40]
        return JsonResponse({'entries':[{k:e.get(k) for k in ['name','description','discipline']}|{'asset':e.get('scopeId')} for e in found]})
    if action=='unmapped' and req.method=='GET':
        # Owner-only CSV of ARX → SAPAC log entries that match no single MIDP deliverable.
        report=next((r for r in reports() if r.get('stage')=='arxSapac'),None)
        if not report:return JsonResponse({'error':'No ARX → SAPAC log is published.'},status=404)
        midp=Snapshot.objects.filter(key='midp').first();m=match(midp.data.get('entries',[]) if midp else [],report,scope_rows())
        safe=lambda v:"'"+text(v) if re.match(r'^[=+@\-\t\r]',text(v)) else text(v)
        out=io.StringIO();w=csv.writer(out,quoting=csv.QUOTE_ALL,lineterminator='\r\n')
        w.writerow(['Submitted document','Title','Submission date','Review ID','Revision','Outcome','Why not mapped','Detail','Log row','Log file','Log date'])
        for kind,rows in [('Not in the MIDP',m['unmatched']),('More than one match',m['ambiguous'])]:
            for r in rows:w.writerow([safe(x) for x in [r.get('name'),r.get('title'),r.get('date'),r.get('reference'),r.get('revision'),r.get('status'),kind,r.get('reason'),r.get('sourceRow'),report.get('source'),report.get('asOf')]])
        res=HttpResponse('\ufeff'+out.getvalue(),content_type='text/csv; charset=utf-8');res['Content-Disposition']='attachment; filename="M1_ARX_SAPAC_Not_Mapped_'+text(report.get('asOf'))+'.csv"';res['Cache-Control']='no-store';return res
    if req.method!='POST':return JsonResponse({'error':'Method not allowed.'},status=405)
    try:
        if len(req.body)>4000000:raise ValueError('Use a file smaller than 4 MB.')
        if action=='workbook':
            with zipfile.ZipFile(io.BytesIO(req.body)) as z:
                if len(z.infolist())>3000 or sum(i.file_size for i in z.infolist())>30000000:raise ValueError('Workbook is too large when expanded.')
            book=load_workbook(io.BytesIO(req.body),read_only=True,data_only=True)
            try:
                if len(book.worksheets)>20 or any((s.max_row or 0)>10000 or (s.max_column or 0)>80 for s in book):raise ValueError('Use a log with at most 20 sheets, 10,000 entries and 80 columns.')
                sheets=[{'name':s.title,'rows':[[v.isoformat()[:10] if isinstance(v,(date,datetime)) else v if v is not None else '' for v in row] for row in s.iter_rows(values_only=True)]} for s in book]
            finally:book.close()
            return JsonResponse({'sheets':sheets})
        data=json.loads(req.body);p=validate(data);midp=Snapshot.objects.filter(key='midp').first();entries=midp.data.get('entries',[]) if midp else [];scope=scope_rows();m=match(entries,p,scope,include_suggestions=action=='preview')
        if not entries:raise ValueError('Load the MIDP before importing a log.')
        with transaction.atomic():
            record,_=Snapshot.objects.get_or_create(key='submissions/'+p['stage'],defaults={'data':{}});record=Snapshot.objects.select_for_update().get(pk=record.pk);old=record.data;revision=old.get('revision',0)
            if action=='preview':
                previous=match(entries,old,scope)['byId'];return JsonResponse({**{k:m[k] for k in ['matched','unmatched','ambiguous']},'baseRevision':revision,**{k:p[k] for k in ['voidCount','duplicateCount','missingDates']},'removedMatches':len(set(previous)-set(m['byId'])),'sample':[{**{k:e.get(k) for k in ['name','discipline']},'asset':e.get('scopeId'),**m['byId'][e['id']]} for e in entries if e['id'] in m['byId']][:30]})
            if action!='import':return JsonResponse({'error':'Action not available.'},status=404)
            if data.get('baseRevision')!=revision:raise ValueError('This log changed. Preview it again.')
            if old and p['asOf']<old['asOf']:raise ValueError('An older log cannot replace the current log.')
            if not m['matched']:raise ValueError('No unique MIDP matches. Check the document column.')
            p.update(revision=revision+1,updatedAt=int(time.time()*1000));record.data=p;record.save()
        return JsonResponse({'saved':True,'stage':p['stage'],'revision':p['revision']})
    except (ValueError,TypeError,KeyError,zipfile.BadZipFile) as e:return JsonResponse({'error':str(e)},status=400)
