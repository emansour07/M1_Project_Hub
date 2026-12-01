import json
from django.test import TestCase,Client
from django.contrib.auth import get_user_model
from .models import Snapshot
from .submissions import match,validate,attach

NAME='M1-102-SAP-US1-05-BM003-BNM-XX-900001'
class SubmissionTests(TestCase):
    def test_new_codes_normalization_and_serial_suggestions(self):
        scope=[dict(id='Island-A33',code='A33',proposed='US1',parcel='102',aliases=['A33','US1'])]
        e=dict(id='one',name='M1-102-SAP-US1-05-AR010-DWG-XX-000001')
        r={'rows':[{'name':'M1_FXX_ARX_USA_5_AR010_PDF_XX_1_REV02.pdf'}]}
        self.assertEqual(match([e],r,scope)['matched'],1)
        r={'rows':[{'name':e['name'].replace('000001','700001').replace('US1','USA')}]}
        m=match([e],r,scope,include_suggestions=True)
        self.assertEqual(m['matched'],0)
        self.assertEqual(m['unmatched'][0]['suggestions'][0]['id'],'one')
        r['mappings']=[dict(source=e['name'].replace('000001','700001'),target=e['name'])]
        self.assertEqual(match([e],r,scope)['matched'],1)
    def test_saved_title_guard(self):
        source=NAME.replace('900001','700001')
        p=dict(stage='arxSapac',source='checked.xlsx',asOf='2026-11-25',rows=[dict(name=source,date='2026-11-10')],mappings=[dict(source=source,target=NAME,targetDescription='Foundation plan')])
        p=validate(p)
        self.assertEqual(p['mappings'][0]['targetDescription'],'Foundation plan')
        self.assertEqual(match([dict(id='one',name=NAME,description='FOUNDATION PLAN')],p)['matched'],1)
        result=match([dict(id='one',name=NAME,description='Roof plan')],p)
        self.assertEqual(result['matched'],0)
        self.assertIn('title changed',result['unmatched'][0]['reason'])
    def setUp(self):
        self.entries=[dict(id='one',name=NAME+'-R00',scopeId='Island-A33',discipline='ARCH')]
        Snapshot.objects.create(key='midp',data={'entries':self.entries})
        self.owner=get_user_model().objects.create_superuser(username='owner',email='owner@example.test',password='test-only-credential')
        self.payload=dict(stage='arxSapac',source='log.xlsx',asOf='2026-11-25',baseRevision=0,rows=[dict(name=NAME+'-R00.rvt',date='2026-11-10',reference='1'),dict(name=NAME+'-R01.rvt',date='2026-11-20',reference='2'),dict(name=NAME+'-R01.nwc',date='2026-11-20',reference='2')])
    def test_dates_history_and_ambiguity(self):
        m=match(self.entries,validate(self.payload));self.assertEqual(m['byId']['one']['date'],'2026-11-20');self.assertEqual(len(m['byId']['one']['history']),2)
        ambiguous=match(self.entries+[dict(self.entries[0],id='two')],validate(self.payload));self.assertEqual(ambiguous['matched'],0);self.assertEqual(len(ambiguous['ambiguous']),3)
    def test_owner_publish_replace_and_public_snapshot(self):
        self.assertEqual(self.client.post('/api/submissions/import',data=json.dumps(self.payload),content_type='application/json').status_code,403)
        self.client.force_login(self.owner)
        preview=self.client.post('/api/submissions/preview',data=json.dumps(self.payload),content_type='application/json');self.assertEqual(preview.status_code,200);self.assertEqual(preview.json()['matched'],1)
        self.assertEqual(self.client.get('/api/submissions/workspace').json()['reports'],[])
        response=self.client.post('/api/submissions/import',data=json.dumps(self.payload),content_type='application/json');self.assertEqual(response.status_code,200,response.content)
        self.assertEqual(self.client.post('/api/submissions/import',data=json.dumps(self.payload),content_type='application/json').status_code,400)
        self.payload['baseRevision']=1;self.payload['rows']=self.payload['rows'][1:]
        self.assertEqual(self.client.post('/api/submissions/import',data=json.dumps(self.payload),content_type='application/json').status_code,200)
        self.client.logout();data=attach({'entries':self.entries});self.assertEqual(data['entries'][0]['arxSapacDate'],'2026-11-20');self.assertEqual(len(data['entries'][0]['submissions']['arxSapac']['history']),1)
        self.assertEqual(self.client.get('/api/submissions/workspace').status_code,403)
    def test_csrf_enforced(self):
        c=Client(enforce_csrf_checks=True);c.force_login(self.owner);self.assertEqual(c.post('/api/submissions/import',data=json.dumps(self.payload),content_type='application/json').status_code,403)
    def test_void_and_future(self):
        p={**self.payload,'rows':[{'name':NAME,'date':'2026-11-01','workflowStatus':'VOID'},*self.payload['rows']]};self.assertEqual(validate(p)['voidCount'],1)
        with self.assertRaises(ValueError):validate({**self.payload,'rows':[{'name':NAME,'date':'2030-01-01'}]})

    def test_flexible_codes_titles_and_saved_matches(self):
        scope=[dict(id='Island-A33',code='A33',proposed='US1',parcel='102',aliases=['A33','US1'])]
        old=NAME.replace('-102-SAP-US1-','-FXX-ARX-A33-')
        report={'rows':[dict(name='cover.pdf',title='Drawing '+old+'-R00 title',date='2026-11-10',reference='1'),dict(name=old+'-R00.dwg',date='2026-11-10',reference='1')]}
        m=match(self.entries,report,scope);self.assertEqual(m['matched'],1);self.assertEqual(len(m['byId']['one']['history']),1)
        for bad in [NAME.replace('-102-','-121-'),NAME.replace('-05-','-42-'),NAME.replace('900001','900002')]:self.assertEqual(match(self.entries,{'rows':[{'name':bad}]},scope)['matched'],0)
        self.assertEqual(match(self.entries+[dict(self.entries[0],id='copy')],report,scope)['matched'],0)
        self.payload['mappings']=[dict(source=NAME.replace('900001','955011'),target=NAME)]
        self.payload['rows']=[dict(name=NAME.replace('900001','955011')+'.pdf',date='2026-11-10')]
        self.client.force_login(self.owner)
        response=self.client.post('/api/submissions/import',data=json.dumps(self.payload),content_type='application/json');self.assertEqual(response.status_code,200,response.content)
        saved=self.client.get('/api/submissions/workspace').json()['reports'][0];self.assertEqual(saved['mappings'],self.payload['mappings'])
        self.assertEqual(self.client.get('/api/submissions/search',{'q':'US1'}).json()['entries'][0]['name'],self.entries[0]['name'])
        self.assertEqual(attach({'entries':self.entries})['entries'][0]['arxSapacDate'],'2026-11-10')
        self.assertEqual(match([dict(self.entries[0],name=NAME.replace('900001','900004'))],validate(self.payload),scope)['matched'],0)
    def test_dashboard_unmapped_details(self):
        report=validate({**self.payload,'rows':self.payload['rows']+[dict(name='UNMATCHED-001',title='Missing drawing',date='2026-11-22',sourceRow=7)]})
        Snapshot.objects.create(key='submissions/arxSapac',data=report)
        Snapshot.objects.create(key='submissions/sapacMace',data=validate({**self.payload,'stage':'sapacMace','rows':[dict(name='MACE-OTHER',date='2026-11-22')]}))
        result=attach({'entries':self.entries})
        self.assertEqual(len(result['entries']),1)
        self.assertEqual(len(result['submissionGaps']['rows']),1)
        gap=result['submissionGaps']['rows'][0]
        self.assertEqual(gap['name'],'UNMATCHED-001')
        self.assertEqual(gap['sourceRow'],7)
        self.assertTrue(gap['reason'])
        self.assertNotIn('mappings',result['submissionGaps'])
        updated=attach({'entries':self.entries+[dict(id='corrected',name='UNMATCHED-001')]})
        self.assertEqual(updated['submissionGaps']['rows'],[])

    def test_workflow_quantities_and_mapped_register(self):
        from .submissions import submission_gap_details
        missing=NAME.replace('900001','900002')
        rows=[dict(name=n,reference='1',workflowName='Utilities',date='2026-11-20') for n in [NAME+'.rvt',NAME+'.nwc',missing+'.rvt',missing.replace('-BNM-','-BGM-')+'.dwfx']]
        rows.append(dict(name=NAME+'-R01.ifc',reference='2',workflowName='Utilities',date='2026-11-25'))
        report=dict(stage='arxSapac',source='log.xlsx',asOf='2026-11-30',rows=rows)
        d=submission_gap_details(report,match(self.entries,report))
        self.assertEqual(d['quantities'],dict(total=2,mapped=1,unmapped=1))
        self.assertEqual(len(d['mappedRows']),3)
        self.assertEqual(d['mappedRows'][0]['workflowCounts'],dict(total=2,mapped=1,unmapped=1))
        self.assertEqual(d['mappedRows'][2]['workflowCounts'],dict(total=1,mapped=1,unmapped=0))
        self.assertEqual(d['rows'][0]['workflowName'],'Utilities')
        self.assertEqual(d['mappedRows'][0]['midpName'],self.entries[0]['name'])

class HistoricalExternalWorksTests(TestCase):
    def test_supporting_attachments_keep_bar_bending_schedules(self):
        excluded=['M1-MAC-ALL-CHK-BIM-0015-R00_M1_MAINLAND.xlsx','M1-MAC-ALL-CHK-BIM-0015-R01_M1_ISLAND.xlsx','CRS A55.xlsx','CRS_VS1_Answer.xlsx']
        kept=['Bar Bending Schedule IWT.xlsx','Bar Bending Schedule-SVS.xlsx','Unknown attachment.xlsx','M1-102-SAP-IWT-05-ST200-DWG-XX-000001_CRS.pdf']
        rows=[dict(name=n,date='2026-11-30') for n in excluded+kept]
        self.assertEqual([r['name'] for r in match([],{'rows':rows})['unmatched']],kept)
        self.assertEqual(match([dict(id=str(i),name=r['name']) for i,r in enumerate(rows)],{'rows':rows})['matched'],len(kept))

    def test_confirmed_legacy_numbers_and_binders(self):
        e={'id':'utility','scopeId':'Mainland-EW-UTL','name':'M1-121-SAP-ESU-05-WU630-DWG-XX-000001'}
        r={'rows':[{'name':'M1-FXX-ARX-XXX-05-WU630-PDF-XX-000001-R00.pdf','date':'2026-11-01'},{'name':'PW-BIND.pdf'},{'name':'BAR BENDING SCHEDULE.xlsx'}]}
        result=match([e],r)
        self.assertEqual(result['matched'],1)
        self.assertEqual([x['name'] for x in result['unmatched']],['BAR BENDING SCHEDULE.xlsx'])
    def test_roads_and_grading_keep_their_original_distinct_codes(self):
        entries=[{'id':'road','scopeId':'Mainland-EW-ROD','name':'M1-121-SAP-ERF-05-CV601-DWG-XX-000001'},{'id':'grading','scopeId':'Mainland-EW-GRD','name':'M1-121-SAP-ESC-05-CV601-DWG-XX-000001'}]
        result=match(entries,{'rows':[{'name':'M1-121-SAP-XXX-05-CV601-DWG-XX-000001.pdf'}]})
        self.assertEqual(list(result['byId']),['road'])

class SubmissionExclusionTests(TestCase):
    def test_island_legacy_codes_preserve_submissions_without_ambiguous_credit(self):
        specs=[('ROD','ERF','XXX','RD608'),('GRD','ESC','YYY','CV601'),('LAN','ESH','XXX','LS001'),('UTL','ESU','XXX','WU630')]
        entries=[dict(id=i,scopeId='Island-EW-'+i,name=f'M1-102-SAP-{code}-05-{disc}-DWG-XX-000001') for i,code,old,disc in specs]
        rows=[dict(name=f'M1-102-SAP-{old}-05-{disc}-DWG-XX-000001-R00.pdf',date='2026-11-26') for i,code,old,disc in specs]
        self.assertEqual(match(entries,dict(rows=rows))['matched'],4)
        self.assertEqual(match(entries,dict(rows=[{**r,'name':r['name'].replace('-102-SAP-','-FXX-ARX-').replace('-DWG-','-PDF-')} for r in rows]))['matched'],4)
        for name in ['M1-121-SAP-XXX-05-RD608-DWG-XX-000001','M1-102-SAP-XXX-42-RD608-DWG-XX-000001','M1-102-SAP-XXX-05-RD608-DWG-XX-000002']:
            self.assertEqual(match(entries,dict(rows=[dict(name=name)]))['matched'],0)
        self.assertEqual(len(match(entries+[{**entries[0],'id':'second'}],dict(rows=[rows[0]]))['ambiguous']),1)

    def test_workflow_and_federation_rules(self):
        workflow='DC1 (DCP) - Design Drawings (RIBA 3) Electrical workflow - Araner'
        entry={'id':'one','name':NAME}
        rows=[{'name':NAME,'workflowName':workflow},{'name':'other.pdf','workflowName':workflow.replace('Electrical','Mechanical')},{'name':'M1-FXX-SAP-MVS-05-BM100-BFM-XX-900018.nwd'},{'name':'Bar Bending Schedule IWT.xlsx'},{'name':NAME,'workflowName':workflow.replace('RIBA 3','RIBA 4')}]
        result=match([entry],{'rows':rows})
        self.assertEqual(result['matched'],1)
        self.assertEqual(result['byId']['one']['entries'],1)
        self.assertEqual([r['name'] for r in result['unmatched']],['Bar Bending Schedule IWT.xlsx'])
