"""Extract formatting only from the approved MIDP; never bundle delivery data."""
from pathlib import Path
import sys,json,zipfile,re,base64,posixpath
from lxml import etree as E
from openpyxl import load_workbook
src=Path(sys.argv[1]);dest=Path(__file__).parent/'company/hub/midp-approved-layout.json'
N='http://schemas.openxmlformats.org/spreadsheetml/2006/main';Q=lambda x:'{'+N+'}'+x
R='http://schemas.openxmlformats.org/officeDocument/2006/relationships'
RP=re.compile(r'<row\b[^>]*?(?:/>|>.*?</row>)',re.S)
with zipfile.ZipFile(src) as z:parts={n:z.read(n) for n in z.namelist()}
wb=E.fromstring(parts['xl/workbook.xml']);rels={r.get('Id'):r.get('Target') for r in E.fromstring(parts['xl/_rels/workbook.xml.rels'])}
strings=[''.join(x.itertext()) for x in E.fromstring(parts['xl/sharedStrings.xml'])] if 'xl/sharedStrings.xml' in parts else []
def val(c):
 v=c.findtext(Q('v'),'')
 return strings[int(v)] if c.get('t')=='s' and v else ''.join(c.find(Q('is')).itertext()) if c.get('t')=='inlineStr' else v
def inline(raw):
 def convert(m):
  c=m[0]
  if ' t="s"' not in c:return c
  i=int(re.search(r'<v>(\d+)</v>',c)[1]);text=strings[i]
  return c[:c.index('>')+1].replace(' t="s"',' t="inlineStr"')+'<is><t xml:space="preserve">'+text.replace('&','&amp;').replace('<','&lt;').replace('>','&gt;')+'</t></is></c>'
 return re.sub(r'<c\b[^>]*?(?:/>|>.*?</c>)',convert,raw,flags=re.S)
def styles(row):return {re.match('[A-Z]+',c.get('r'))[0]:int(c.get('s','0')) for c in row}
assetMeta={};templates=[];matrix={};retained={};binary={}
book=load_workbook(src,read_only=True,data_only=True)
# The same external works codes appear in both parcels.
for row in book['RIBA Matrices'].iter_rows(min_row=3,max_row=42,values_only=True):
 key=(row[0],str(row[1]))
 if key in assetMeta:raise ValueError(f'Duplicate matrix entry for {key}')
 assetMeta[key]=row[2]
for sh in wb.find(Q('sheets')):
 name=sh.get('name');target=rels[sh.get('{'+R+'}id')];part=target.lstrip('/') if target.startswith('/') else posixpath.normpath('xl/'+target)
 raw=parts[part].decode();root=E.fromstring(parts[part]);rows=root.find(Q('sheetData'))
 if name=='RIBA Matrices':
  matrix={'styles':{kind:styles(next(r for r in rows if r.get('r')==str(rn))) for kind,rn in [('title',1),('header',2),('odd',3),('even',4),('total',43)]},'columns':E.tostring(root.find(Q('cols'))).decode(),'pageMargins':E.tostring(root.find(Q('pageMargins'))).decode()}
  continue
 body=next(r for r in rows if val(r.find(Q('c')+'[@r="A'+r.get('r')+'"]')).startswith('M1-'))
 group=next(r for r in rows if val(r.find(Q('c')+'[@r="A'+r.get('r')+'"]')).startswith('DISCIPLINE:'))
 codes=book[name]['Y2'].value.split('\n')[0]
 region={'102':'Island','121':'Mainland','Subsea':'Subsea','GEN':'General'}[name.split('-')[0]]
 asset=assetMeta[region,codes]
 header=''.join(inline(m[0]) for m in RP.finditer(raw) if int(re.search(r'\br="(\d+)"',m[0])[1])<=7)
 raw=re.sub(r'<sheetData\b[^>]*>.*?</sheetData>','<sheetData>'+header+'{{ROWS}}</sheetData>',raw,flags=re.S)
 headerMerges=[m.get('ref') for m in root.findall('.//'+Q('mergeCell')) if max(map(int,re.findall(r'\d+',m.get('ref'))))<=7]
 raw=re.sub(r'<mergeCells\b[^>]*>.*?</mergeCells>','{{MERGES}}',raw,flags=re.S)
 raw=re.sub(r'<dimension\b[^>]*/>','<dimension ref="A1:BE{{END}}"/>',raw)
 raw=re.sub(r'<rowBreaks\b[^>]*>.*?</rowBreaks>','',raw,flags=re.S)
 raw=re.sub(r'<colBreaks\b[^>]*>.*?</colBreaks>','',raw,flags=re.S)
 # Remove Excel's selected range, never the existing frozen columns/header.
 raw=re.sub(r'<selection\b[^>]*/>','',raw)
 rp='xl/worksheets/_rels/'+Path(part).name+'.rels'
 templates.append({'tab':name,'codes':codes,'region':region,'asset':asset,'xml':raw,'bodyStyles':styles(body),'groupStyle':styles(group)['A'],'merges':headerMerges,'rels':parts[rp].decode() if rp in parts else ''})
for n,b in parts.items():
 if n in ['xl/styles.xml','xl/theme/theme1.xml'] or n.startswith('xl/drawings/'):
  retained[n]=b.decode()
 elif n.startswith('xl/media/'):binary[n]=base64.b64encode(b).decode()
book.close()
# Retain only content types needed by the clean workbook package.
types=E.fromstring(parts['[Content_Types].xml'])
extras=[E.tostring(e).decode() for e in types if e.get('PartName','').startswith('/xl/drawings/') or e.get('Extension') and e.get('Extension') not in ['xml','rels']]
out={'reference':'M1-FXX-SAP-XXX-XX-GB001-MDP-XX-000001','assets':templates,'matrix':matrix,'parts':retained,'binary':binary,'contentTypes':extras,'stages':['22','32','42','05','XX'],'stageLabels':{'22':'RIBA 2_22','32':'RIBA 3_32','42':'RIBA 4_42','05':'RIBA 5_05','XX':'General_XX'}}
dest.write_text(json.dumps(out,separators=(',',':')),encoding='utf8')
print(json.dumps({'assets':len(templates),'bytes':dest.stat().st_size,'logos':len(binary),'dataRows':0}))
