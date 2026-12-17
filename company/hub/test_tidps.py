import io
from datetime import date
from django.test import TestCase
from openpyxl import Workbook, load_workbook
from .tidps import extract_source, merge_sources, export_merged
from .models import Snapshot

class TidpTests(TestCase):
    def test_export_scope_partition(self):
        from .midp_approved import scope_rows,filename
        rows=[{'scopeId':a,'projectStage':s} for a,s in [('Island-G01','32'),('Island-G01','42'),('Island-G01','05'),('Island-EW-UTL','32'),('Island-EW-UTL','42'),('Project-GEN','XX'),('Island-G01','22')]]
        self.assertEqual(len(scope_rows(rows,'additional')),5)
        self.assertEqual(scope_rows(rows,'original'),rows[1:3])
        self.assertEqual(scope_rows(rows),rows)
        self.assertTrue(filename('additional').endswith('_Additional_Scope.xlsx'))
        with self.assertRaises(ValueError):scope_rows(rows,'wrong')
    def test_exact_selection(self):
        from .midp_approved import selected_rows
        snap={'generation':'v1','entries':[{'id':'a','name':'same'},{'id':'b','name':'same'},{'id':'c'}]}
        self.assertEqual(len(selected_rows(snap,{'generation':'v1','rowIds':['a','b']})),2)
        for params in [{'generation':'old','rowIds':['a']},{'generation':'v1','rowIds':['gone']},{'generation':'v1','rowIds':[]}]:
            with self.assertRaises(ValueError):selected_rows(snap,params)
    def setUp(self):
        self.scope=[{'id':'Island-A','code':'A','name':'Asset A','zone':'Island','proposed':'A','aliases':['A'],'ambiguous':[],'filename':'M1-FXX-SAP-A-05-LD000-LOD-XX-000001_TIDP_A.xlsx'}]
    def record(self,ident='a',approval='approved'):
        w=Workbook();s=w.active;s.title='ARCH'
        for c,v in {1:'DELIVERABLE (TITLE)',2:'DESCRIPTION',28:'Issue Date',55:'Planned Date',56:'Forecast Date',57:'MACE_ACC_Status'}.items():s.cell(1,c,v)
        s.cell(2,3,'.rvt');s.cell(3,1,'BIM Models')
        for c,v in {1:'M1-FXX-SAP-A-05-BM010-BNM-XX-000001-R00',2:'Model',3:'Yes',18:'A',55:date(2026,11,16),56:date(2026,11,18),57:approval}.items():s.cell(4,c,v)
        s.cell(5,1,'M1-FXX-SAP-OTHER-05-BM010-BNM-XX-000001-R00');s.cell(5,2,'Outside scope')
        output=io.BytesIO();w.save(output)
        return extract_source(output.getvalue(),{'name':self.scope[0]['filename'],'itemId':ident,'version':1},self.scope)
    def test_merge_and_formatted_full_or_date_export(self):
        a=self.record();b=self.record('b');entries=merge_sources([a,b])
        self.assertEqual(len(entries),2);self.assertEqual(entries[0]['duplicateCount'],1)
        self.assertEqual(entries[0]['plannedDate'],'2026-11-16');self.assertEqual(entries[0]['forecastDate'],'2026-11-18')
        self.assertFalse(entries[0]['conflict'])
        Snapshot.objects.create(key='tidp:test:0',data=a);Snapshot.objects.create(key='tidp:test:1',data=b)
        snap={'generation':'test','recordCount':2,'entries':entries}
        for filters in [{},{'start':'2026-11-16','end':'2026-11-16'}]:
            out=export_merged(snap,filters);w=load_workbook(io.BytesIO(out),data_only=True)
            self.assertEqual(w.sheetnames,['RIBA Matrices','Island-A']);self.assertEqual(w['Island-A']['BC9'].value,'approved');self.assertEqual(w['Island-A']['BD9'].value.date(),date(2026,11,16));self.assertEqual(w['Island-A']['A9'].value,w['Island-A']['A10'].value);self.assertEqual(w['RIBA Matrices']['I4'].value,2);w.close()
        with self.assertRaises(ValueError):export_merged(snap,{'start':'2026-11-17','end':'2026-11-16'})
    def test_repeated_names_retain_each_rows_approval(self):
        entries=merge_sources([self.record(),self.record('b','rejected')])
        self.assertEqual(len(entries),2);self.assertTrue(entries[0]['conflict']);self.assertEqual([r['approvalStatus'] for r in entries],['approved','rejected'])

    def test_source_rename_clears_affected_rows(self):
        a=self.record();b=self.record('b')
        self.assertEqual(sum(bool(r['duplicateCount']) for r in merge_sources([a,b])),2)
        b['entries'][0]['name']=b['entries'][0]['name'].replace('000001','000002')
        rows=merge_sources([a,b]);self.assertEqual(len(rows),2);self.assertEqual(sum(bool(r['duplicateCount']) for r in rows),0)

    def test_gen_reads_scoped_and_project_general_but_not_empty_shells(self):
        w=Workbook();s=w.active;s.title='GEN'
        s.cell(1,1,'DELIVERABLE (TITLE)');s.cell(1,2,'DESCRIPTION');s.cell(1,28,'Issue Date');s.cell(1,57,'MACE_ACC_Status')
        s.append(['M1-102-SAP-A-42-BM100-BFM-XX-900001','Asset federation'])
        s.append(['M1-YYY-SAP-XXX-42-GEXXX-RPR-XX-000001','General report'])
        s.append(['M1---------',''])
        s.append(['M1-102-SAP-OTHER-42-BM100-BFM-XX-900001','Outside scope'])
        out=io.BytesIO();w.save(out)
        record=extract_source(out.getvalue(),{'name':'M1-YYY-SAP-GEN-05-LD000-LOD-XX-000001_TIDP_GEN.xlsx','itemId':'gen','version':1},self.scope)
        self.assertEqual(len(record['entries']),2)
        self.assertEqual({r['scopeId'] for r in record['entries']},{'Island-A','Project-GEN'})
