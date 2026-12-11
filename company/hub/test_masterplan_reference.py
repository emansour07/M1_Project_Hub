from django.test import TestCase
from .masterplan_reference import image, plans, snapshot
from .companies import defaults

class DrawingReferenceTests(TestCase):
    def test_fallback_preserves_scope_and_source_levels(self):
        assets=[{'id':'Mainland-WP1','zone':'Mainland','code':'WP1','name':'Pump Station','party':'ARX'}]
        result=plans(assets,[{'scopeId':'Mainland-WP1','projectStage':'42','category':'Models'}],defaults(),{})
        self.assertEqual(sum(len(p['assets']) for p in result),1)
        asset=result[1]['assets'][0]
        self.assertEqual(asset['models'],1)
        self.assertEqual(asset['drawing']['levels'][0]['ffl'],'-0.008')
        self.assertEqual(asset['drawing']['taggedFfl'],'5.749')

    def test_reference_images_and_missing_region(self):
        self.assertEqual(image('Island')[:3],b'\xff\xd8\xff')
        response=self.client.get('/api/masterplans/reference/Mainland/image')
        self.assertEqual(response.status_code,200)
        self.assertEqual(response['Content-Type'],'image/jpeg')
        self.assertEqual(self.client.get('/api/masterplans/reference/Other/image').status_code,404)
        self.assertEqual(snapshot()['version'],'2026-12-10')
