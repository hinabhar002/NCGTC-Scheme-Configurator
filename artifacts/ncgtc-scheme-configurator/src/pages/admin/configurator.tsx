import { useState, useEffect } from 'react';
import { useRoute, useLocation } from 'wouter';
import { AdminLayout } from '@/components/layouts';
import { useStore } from '@/store';
import { Scheme, SchemeSection, SectionType } from '@/store/schema';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Card } from '@/components/ui/card';
import { ArrowLeft, Plus, Trash2, Save, Check, Globe, ChevronUp, ChevronDown } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';

export default function Configurator() {
  const [, params] = useRoute('/admin/schemes/:code/edit');
  const isNew = !params?.code;
  const { schemes, addScheme, updateScheme } = useStore();
  const [, setLocation] = useLocation();
  const { toast } = useToast();

  const initialDraft: Scheme = {
    id: `s-${Math.random().toString(36).substr(2, 9)}`,
    code: '',
    slug: '',
    name: '',
    shortDescription: '',
    productGroup: 'Product I',
    status: 'draft',
    effectiveFrom: new Date().toISOString().split('T')[0],
    objective: '',
    displayOrder: schemes.length + 1,
    lastUpdated: new Date().toISOString(),
    sections: [],
    documents: [],
    mlis: []
  };

  const [draft, setDraft] = useState<Scheme>(initialDraft);
  const [activeTab, setActiveTab] = useState('basic');
  const [editingSection, setEditingSection] = useState<SchemeSection | null>(null);
  const [isSectionDialogOpen, setIsSectionDialogOpen] = useState(false);

  useEffect(() => {
    if (!isNew && params?.code) {
      const existing = schemes.find(s => s.code.toLowerCase() === params.code?.toLowerCase());
      if (existing) {
        setDraft({ ...existing });
      } else {
        toast({ title: 'Error', description: 'Scheme not found.', variant: 'destructive' });
        setLocation('/admin');
      }
    }
  }, [isNew, params, schemes, setLocation, toast]);

  const handleSave = (status: 'draft' | 'published') => {
    if (!draft.code || !draft.name) {
      toast({ title: 'Validation Error', description: 'Code and Name are required.', variant: 'destructive' });
      return;
    }

    const finalSlug = draft.code.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const updated = { ...draft, slug: finalSlug, status, lastUpdated: new Date().toISOString() };

    if (isNew) {
      addScheme(updated);
    } else {
      updateScheme(updated.id, updated);
    }

    toast({ 
      title: 'Success', 
      description: `Scheme successfully ${status === 'published' ? 'published' : 'saved as draft'}.` 
    });
    setLocation('/admin');
  };

  const handleAddSection = () => {
    setEditingSection({
      id: `sec-${Math.random().toString(36).substr(2, 9)}`,
      type: 'richText',
      title: '',
      description: '',
      items: [],
      displayOrder: draft.sections.length + 1,
      visible: true
    });
    setIsSectionDialogOpen(true);
  };

  const handleSaveSection = () => {
    if (!editingSection || !editingSection.title) {
      toast({ title: 'Validation Error', description: 'Section title is required.', variant: 'destructive' });
      return;
    }

    setDraft(prev => {
      const exists = prev.sections.find(s => s.id === editingSection.id);
      if (exists) {
        return { ...prev, sections: prev.sections.map(s => s.id === editingSection.id ? editingSection : s) };
      }
      return { ...prev, sections: [...prev.sections, editingSection] };
    });

    setIsSectionDialogOpen(false);
    setEditingSection(null);
  };

  const handleDeleteSection = (id: string) => {
    if (confirm('Are you sure you want to delete this section?')) {
      setDraft(prev => ({ ...prev, sections: prev.sections.filter(s => s.id !== id) }));
    }
  };

  const handleMoveSection = (index: number, direction: 'up' | 'down') => {
    setDraft(prev => {
      const newSections = [...prev.sections.sort((a, b) => a.displayOrder - b.displayOrder)];
      if (direction === 'up' && index > 0) {
        // Swap displayOrders
        const temp = newSections[index].displayOrder;
        newSections[index].displayOrder = newSections[index - 1].displayOrder;
        newSections[index - 1].displayOrder = temp;
      } else if (direction === 'down' && index < newSections.length - 1) {
        // Swap displayOrders
        const temp = newSections[index].displayOrder;
        newSections[index].displayOrder = newSections[index + 1].displayOrder;
        newSections[index + 1].displayOrder = temp;
      }
      return { ...prev, sections: newSections };
    });
  };

  return (
    <AdminLayout>
      <div className="flex items-center gap-4 mb-6">
        <Button variant="ghost" size="icon" onClick={() => setLocation('/admin')} className="text-muted-foreground">
          <ArrowLeft className="w-5 h-5" />
        </Button>
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-foreground flex items-center gap-3">
            {isNew ? 'Create New Scheme' : `Edit Scheme: ${draft.code}`}
            {!isNew && (
              <Badge variant={draft.status === 'published' ? 'success' : 'warning'} className="text-xs uppercase">
                {draft.status}
              </Badge>
            )}
          </h1>
          <p className="text-muted-foreground mt-1">Configure scheme details, sections, and metadata.</p>
        </div>
        <div className="ml-auto flex gap-2 sm:gap-3">
          {!isNew && draft.slug && (
            <Button variant="outline" asChild className="hidden sm:flex gap-2">
              <a href={`/schemes/${draft.slug}`} target="_blank" rel="noreferrer">
                <Globe className="w-4 h-4" /> Preview
              </a>
            </Button>
          )}
          <Button variant="outline" onClick={() => handleSave('draft')} className="gap-2">
            <Save className="w-4 h-4" /> Save as Draft
          </Button>
          <Button onClick={() => handleSave('published')} className="gap-2 bg-primary">
            <Check className="w-4 h-4" /> Publish
          </Button>
        </div>
      </div>

      <div className="bg-white rounded-xl shadow-sm border">
        <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
          <div className="border-b px-6 py-2 bg-muted/10">
            <TabsList className="bg-transparent space-x-2">
              <TabsTrigger value="basic" className="data-[state=active]:bg-white data-[state=active]:shadow-sm">Basic Info</TabsTrigger>
              <TabsTrigger value="sections" className="data-[state=active]:bg-white data-[state=active]:shadow-sm">Sections & Content</TabsTrigger>
              <TabsTrigger value="documents" className="data-[state=active]:bg-white data-[state=active]:shadow-sm">Documents</TabsTrigger>
              <TabsTrigger value="mlis" className="data-[state=active]:bg-white data-[state=active]:shadow-sm">MLIs</TabsTrigger>
            </TabsList>
          </div>

          <TabsContent value="basic" className="p-6 m-0 border-0 focus-visible:ring-0">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-8 max-w-4xl">
              <div className="space-y-4">
                <div>
                  <Label htmlFor="code" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Scheme Code</Label>
                  <Input 
                    id="code" 
                    value={draft.code} 
                    onChange={e => setDraft(prev => ({ ...prev, code: e.target.value.toUpperCase() }))} 
                    placeholder="e.g. CGFEL" 
                    className="mt-1.5"
                  />
                </div>
                <div>
                  <Label htmlFor="name" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Full Name</Label>
                  <Input 
                    id="name" 
                    value={draft.name} 
                    onChange={e => setDraft(prev => ({ ...prev, name: e.target.value }))} 
                    placeholder="Credit Guarantee Fund..." 
                    className="mt-1.5"
                  />
                </div>
                <div>
                  <Label htmlFor="productGroup" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Product Group</Label>
                  <Select 
                    value={draft.productGroup} 
                    onValueChange={(val: any) => setDraft(prev => ({ ...prev, productGroup: val }))}
                  >
                    <SelectTrigger className="mt-1.5">
                      <SelectValue placeholder="Select group" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Product I">Product I</SelectItem>
                      <SelectItem value="Product II">Product II</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label htmlFor="effectiveFrom" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Effective From</Label>
                  <Input 
                    id="effectiveFrom" 
                    type="date" 
                    value={draft.effectiveFrom} 
                    onChange={e => setDraft(prev => ({ ...prev, effectiveFrom: e.target.value }))} 
                    className="mt-1.5"
                  />
                </div>
              </div>

              <div className="space-y-4">
                <div>
                  <Label htmlFor="shortDescription" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Short Description (Card)</Label>
                  <Textarea 
                    id="shortDescription" 
                    value={draft.shortDescription} 
                    onChange={e => setDraft(prev => ({ ...prev, shortDescription: e.target.value }))} 
                    placeholder="Brief summary for the directory card..." 
                    className="mt-1.5 h-24 resize-none"
                  />
                </div>
                <div>
                  <Label htmlFor="objective" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Objective (Banner)</Label>
                  <Textarea 
                    id="objective" 
                    value={draft.objective} 
                    onChange={e => setDraft(prev => ({ ...prev, objective: e.target.value }))} 
                    placeholder="Primary objective shown on the detail page..." 
                    className="mt-1.5 h-32 resize-none"
                  />
                </div>
              </div>
            </div>
          </TabsContent>

          <TabsContent value="sections" className="p-6 m-0 border-0 focus-visible:ring-0">
            <div className="flex justify-between items-center mb-6">
              <h3 className="font-semibold text-foreground">Detail Page Sections</h3>
              <Button onClick={handleAddSection} size="sm" className="gap-2">
                <Plus className="w-4 h-4" /> Add Section
              </Button>
            </div>
            
            {draft.sections.length === 0 ? (
              <div className="text-center py-12 border-2 border-dashed rounded-lg bg-muted/10">
                <p className="text-muted-foreground mb-4">No sections added yet.</p>
                <Button onClick={handleAddSection} variant="outline">Create First Section</Button>
              </div>
            ) : (
              <div className="space-y-3 max-w-4xl">
                {draft.sections.sort((a, b) => a.displayOrder - b.displayOrder).map((section, idx) => (
                  <Card key={section.id} className="overflow-hidden border-border/60 hover:border-primary/50 transition-colors">
                    <div className="p-4 flex items-center gap-4 bg-white">
                      <div className="flex flex-col gap-1 items-center justify-center text-muted-foreground mr-2">
                        <button type="button" onClick={() => handleMoveSection(idx, 'up')} disabled={idx === 0} className="hover:text-primary disabled:opacity-30">
                          <ChevronUp className="w-4 h-4" />
                        </button>
                        <button type="button" onClick={() => handleMoveSection(idx, 'down')} disabled={idx === draft.sections.length - 1} className="hover:text-primary disabled:opacity-30">
                          <ChevronDown className="w-4 h-4" />
                        </button>
                      </div>
                      <div className="w-8 h-8 rounded-full bg-primary/10 text-primary flex items-center justify-center font-bold text-xs">
                        {idx + 1}
                      </div>
                      <div className="flex-1">
                        <h4 className="font-semibold text-foreground">{section.title}</h4>
                        <div className="text-xs flex gap-2 mt-1">
                          <Badge variant="secondary" className="px-1.5 py-0 rounded text-[10px] font-medium uppercase tracking-wider">
                            {section.type}
                          </Badge>
                          {!section.visible && (
                            <Badge variant="outline" className="px-1.5 py-0 rounded text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                              Hidden
                            </Badge>
                          )}
                        </div>
                      </div>
                      <div className="flex gap-2">
                        <Button variant="outline" size="sm" onClick={() => { setEditingSection(section); setIsSectionDialogOpen(true); }}>
                          Edit
                        </Button>
                        <Button variant="ghost" size="icon" onClick={() => handleDeleteSection(section.id)} className="text-destructive hover:bg-destructive/10">
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </TabsContent>

          <TabsContent value="documents" className="p-6 m-0 border-0 focus-visible:ring-0">
            <div className="text-center py-12 border-2 border-dashed rounded-lg bg-muted/10 max-w-4xl">
              <p className="text-muted-foreground">Document management is coming soon.</p>
            </div>
          </TabsContent>

          <TabsContent value="mlis" className="p-6 m-0 border-0 focus-visible:ring-0">
            <div className="text-center py-12 border-2 border-dashed rounded-lg bg-muted/10 max-w-4xl">
              <p className="text-muted-foreground">MLI mapping is coming soon.</p>
            </div>
          </TabsContent>
        </Tabs>
      </div>

      <Dialog open={isSectionDialogOpen} onOpenChange={setIsSectionDialogOpen}>
        <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingSection?.title ? 'Edit Section' : 'Add Section'}</DialogTitle>
          </DialogHeader>
          
          {editingSection && (
            <div className="grid gap-6 py-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label htmlFor="sec-title">Section Title</Label>
                  <Input 
                    id="sec-title" 
                    value={editingSection.title} 
                    onChange={e => setEditingSection({ ...editingSection, title: e.target.value })} 
                    placeholder="e.g. Eligibility Criteria" 
                    className="mt-1.5"
                  />
                </div>
                <div>
                  <Label htmlFor="sec-type">Content Type</Label>
                  <Select 
                    value={editingSection.type} 
                    onValueChange={(val: SectionType) => setEditingSection({ ...editingSection, type: val, items: [] })}
                  >
                    <SelectTrigger className="mt-1.5">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="richText">Rich Text / Overview</SelectItem>
                      <SelectItem value="featureCards">Feature Cards</SelectItem>
                      <SelectItem value="eligibility">Eligibility List (Bullet Points)</SelectItem>
                      <SelectItem value="coverage">Coverage Details</SelectItem>
                      <SelectItem value="timeline">Timeline / Process</SelectItem>
                      <SelectItem value="faq">FAQ</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {(editingSection.type === 'richText' || editingSection.type === 'featureCards') && (
                <div>
                  <Label htmlFor="sec-desc">Description (Optional)</Label>
                  <Textarea 
                    id="sec-desc" 
                    value={editingSection.description || ''} 
                    onChange={e => setEditingSection({ ...editingSection, description: e.target.value })} 
                    placeholder="Add some descriptive text here..." 
                    className="mt-1.5 h-32"
                  />
                </div>
              )}

              {editingSection.type !== 'richText' && (
                <div className="space-y-4">
                  <div className="flex justify-between items-center border-b pb-2">
                    <Label className="text-base">Content Items</Label>
                    <Button 
                      type="button" 
                      variant="outline" 
                      size="sm" 
                      onClick={() => {
                        const newItem = editingSection.type === 'eligibility' 
                          ? { description: '' } 
                          : { title: '', description: '' };
                        setEditingSection({
                          ...editingSection,
                          items: [...(editingSection.items || []), newItem]
                        });
                      }}
                    >
                      <Plus className="w-4 h-4 mr-2" /> Add Item
                    </Button>
                  </div>
                  
                  {(!editingSection.items || editingSection.items.length === 0) ? (
                    <p className="text-sm text-muted-foreground text-center py-4 bg-muted/20 rounded">No items added. Click 'Add Item' to start.</p>
                  ) : (
                    <div className="space-y-4">
                      {editingSection.items.map((item, idx) => (
                        <div key={idx} className="flex gap-4 items-start p-4 bg-muted/10 rounded-lg border">
                          <div className="flex-1 space-y-3">
                            {editingSection.type !== 'eligibility' && (
                              <div>
                                <Label className="text-xs text-muted-foreground">Title / Heading</Label>
                                <Input 
                                  value={item.title || ''} 
                                  onChange={e => {
                                    const newItems = [...(editingSection.items || [])];
                                    newItems[idx] = { ...newItems[idx], title: e.target.value };
                                    setEditingSection({ ...editingSection, items: newItems });
                                  }} 
                                  placeholder="Item Title"
                                  className="mt-1 h-8"
                                />
                              </div>
                            )}
                            <div>
                              <Label className="text-xs text-muted-foreground">Details / Description</Label>
                              <Textarea 
                                value={item.description || (typeof item === 'string' ? item : '')} 
                                onChange={e => {
                                  const newItems = [...(editingSection.items || [])];
                                  newItems[idx] = { ...newItems[idx], description: e.target.value };
                                  setEditingSection({ ...editingSection, items: newItems });
                                }} 
                                placeholder="Item detail..."
                                className="mt-1 h-20"
                              />
                            </div>
                          </div>
                          <Button 
                            variant="ghost" 
                            size="icon" 
                            className="text-destructive mt-6"
                            onClick={() => {
                              const newItems = editingSection.items!.filter((_, i) => i !== idx);
                              setEditingSection({ ...editingSection, items: newItems });
                            }}
                          >
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setIsSectionDialogOpen(false)}>Cancel</Button>
            <Button onClick={handleSaveSection}>Save Section</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AdminLayout>
  );
}
