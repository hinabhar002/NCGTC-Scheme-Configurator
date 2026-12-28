import { useState, useEffect, useMemo, useRef } from 'react';
import { useRoute, useLocation } from 'wouter';
import { AdminLayout } from '@/components/layouts';
import { useStore } from '@/store';
import { createDefaultSchemeInputChannels, ManagedMLI, Scheme, SchemeConditionOperator, SchemeFieldDefinition, SchemeInputChannel, SchemeInputValidationMode, SchemeMasterDefinition, SchemeMasterValue, SchemeSection, SectionType, SchemeFieldType, SchemeFieldRequirement } from '@/store/schema';
import { ModuleValidationEditor } from '@/components/admin/module-validation-editor';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Card, CardContent } from '@/components/ui/card';
import { ArrowLeft, Plus, Trash2, Save, Check, Globe, ChevronUp, ChevronDown, Database, ListPlus, Pencil, Search } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { appendGeneratedWorkflowModules, saveApiCollectionConfig } from '@/data/api-collection';
import { resolveSharedMasters } from '@/data/shared-masters';
import { addSchemeModules, filterSchemeToModules, getConfiguredSchemeModuleOptions, getSchemeModuleOptions, schemeModuleCategory } from '@/data/scheme-module-selection';

export default function Configurator() {
  const [, params] = useRoute('/admin/schemes/:code/edit');
  const isNew = !params?.code;
  const { schemes, mlis, sharedMasters, codeMasters, codeMasterStatus, addScheme, updateScheme, saveModuleValidations, registryStatus } = useStore();
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const schemeCode = params?.code;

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
    mlis: [],
    fields: [],
    masters: [],
    moduleValidations: [],
    inputChannels: createDefaultSchemeInputChannels(),
  };

  const [draft, setDraft] = useState<Scheme>(initialDraft);
  const [activeTab, setActiveTab] = useState('basic');
  const [editingSection, setEditingSection] = useState<SchemeSection | null>(null);
  const [isSectionDialogOpen, setIsSectionDialogOpen] = useState(false);
  const [editingField, setEditingField] = useState<SchemeFieldDefinition | null>(null);
  const [editingMaster, setEditingMaster] = useState<SchemeMasterDefinition | null>(null);
  const [isFieldDialogOpen, setIsFieldDialogOpen] = useState(false);
  const [isMasterDialogOpen, setIsMasterDialogOpen] = useState(false);
  const [setupComplete, setSetupComplete] = useState(!isNew);
  const [setupMode, setSetupMode] = useState<'new' | 'copy'>('new');
  const [setupSourceCode, setSetupSourceCode] = useState('');
  const [selectedModuleKeys, setSelectedModuleKeys] = useState<string[]>([]);
  const [isAddModulesOpen, setIsAddModulesOpen] = useState(false);
  const [selectedAddModuleKeys, setSelectedAddModuleKeys] = useState<string[]>([]);
  const [selectedMasterKeys, setSelectedMasterKeys] = useState<string[]>([]);
  const [selectedMliIds, setSelectedMliIds] = useState<string[]>([]);
  const [mliSearch, setMliSearch] = useState('');
  const [uploadedMasterFileName, setUploadedMasterFileName] = useState('');
  const [uploadedMasters, setUploadedMasters] = useState<SchemeMasterDefinition[]>([]);

  const availableMasterOptions = useMemo(() => {
    const byKey = new Map<string, SchemeMasterDefinition>();
    schemes.forEach((scheme) => (scheme.masters || []).forEach((master) => {
      if (!byKey.has(master.key)) byKey.set(master.key, master);
    }));
    const officialLabels: Record<string, string> = {
      gender: 'Gender',
      religion: 'Religion',
      casteCategory: 'Caste category',
      state: 'State',
      district: 'District',
      course: 'Course',
      courseType: 'Course type',
      courseCategory: 'Course category',
      relationship: 'Relationship',
      occupation: 'Occupation',
      yesNo: 'Yes / No',
      npa: 'NPA status',
      closure: 'Closure reason',
    };
    Object.entries(codeMasters).forEach(([key, value]) => {
      if (!Array.isArray(value) || value.length === 0 || byKey.has(key) || !(key in officialLabels)) return;
      byKey.set(key, {
        id: `official-${key}`,
        key,
        label: officialLabels[key],
        description: `Official ${officialLabels[key].toLowerCase()} master data available in the workspace.`,
        source: codeMasters.sourceFile,
        versionDate: codeMasters.versionDate,
        values: value.map((item) => ({ code: item.code, label: item.label, active: true })),
      });
    });
    resolveSharedMasters(codeMasters, sharedMasters).forEach((master) => byKey.set(master.key, master));
    return Array.from(byKey.values()).sort((a, b) => a.label.localeCompare(b.label));
  }, [schemes, codeMasters, sharedMasters]);

  const availableSetupModules = useMemo(() => {
    const source = setupMode === 'copy' ? schemes.find((scheme) => scheme.code === setupSourceCode) : undefined;
    return getSchemeModuleOptions(source);
  }, [schemes, setupMode, setupSourceCode]);
  const configuredSchemeModules = useMemo(
    () => getConfiguredSchemeModuleOptions(draft),
    [draft],
  );
  const addableSchemeModules = useMemo(() => {
    const seenCategories = new Set(configuredSchemeModules.map((module) => schemeModuleCategory(module.flow)));
    const options: ReturnType<typeof getSchemeModuleOptions> = [];
    for (const module of [...getSchemeModuleOptions(), ...configuredSchemeModules]) {
      const category = schemeModuleCategory(module.flow);
      if (seenCategories.has(category)) continue;
      seenCategories.add(category);
      options.push(module);
    }
    return options;
  }, [configuredSchemeModules]);
  const setupModuleSignature = availableSetupModules.map((module) => module.key).join('|');
  const assignedMliIds = useMemo(() => new Set((draft.mlis || []).map((mli) => mli.id)), [draft.mlis]);
  const selectedMliCount = mlis.filter((mli) => assignedMliIds.has(mli.id)).length;
  const visibleMlis = useMemo(() => mlis
    .filter((mli) => `${mli.bankName} ${mli.mliCode} ${mli.bankSector} ${mli.status}`.toLowerCase().includes(mliSearch.toLowerCase()))
    .sort((left, right) => Number(assignedMliIds.has(right.id)) - Number(assignedMliIds.has(left.id)) || left.bankName.localeCompare(right.bankName)),
  [mlis, mliSearch, assignedMliIds]);

  const schemeWorkflowOptions = useMemo(() => {
    const flows = [
      ...(draft.sections || [])
        .filter((section) => section.title.toLowerCase().includes('operational workflow'))
        .flatMap((section) => (section.items || []).map((item) => item?.title || '')),
      ...(draft.fields || []).map((field) => field.flow || ''),
    ].map((flow) => flow.trim()).filter(Boolean);
    return Array.from(new Set(flows));
  }, [draft.fields, draft.sections]);

  // Load the draft once (and again when the database copy arrives), so saving a rule keeps other unsaved edits.
  const loadedDraftKey = useRef('');
  useEffect(() => {
    if (!isNew && schemeCode) {
      const draftKey = `${schemeCode}:${registryStatus === 'loading'}`;
      if (loadedDraftKey.current === draftKey) return;
      const existing = schemes.find(s => s.code.toLowerCase() === schemeCode.toLowerCase());
      if (existing) {
        loadedDraftKey.current = draftKey;
        setDraft({ ...existing, inputChannels: existing.inputChannels?.length ? existing.inputChannels : createDefaultSchemeInputChannels() });
      } else {
        toast({ title: 'Error', description: 'Scheme not found.', variant: 'destructive' });
        setLocation('/admin');
      }
    }
  }, [isNew, schemeCode, schemes, registryStatus]);

  useEffect(() => {
    if (!isNew || setupSourceCode || schemes.length === 0) return;
    setSetupSourceCode(schemes[0].code);
  }, [isNew, setupSourceCode, schemes]);

  useEffect(() => {
    if (setupMode !== 'copy') return;
    const source = schemes.find((scheme) => scheme.code === setupSourceCode);
    if (source?.masters?.length && selectedMasterKeys.length === 0) {
      setSelectedMasterKeys(source.masters.map((master) => master.key));
    }
  }, [setupMode, setupSourceCode, schemes, selectedMasterKeys.length]);

  useEffect(() => {
    if (setupMode !== 'copy') {
      setSelectedModuleKeys([]);
      return;
    }
    setSelectedModuleKeys(availableSetupModules.map((module) => module.key));
  }, [setupMode, setupSourceCode, setupModuleSignature]);

  const applySchemeSetup = async () => {
    const source = setupMode === 'copy' ? schemes.find((scheme) => scheme.code === setupSourceCode) : undefined;
    const selectedFlows = availableSetupModules
      .filter((module) => selectedModuleKeys.includes(module.key))
      .map((module) => module.flow);
    if (selectedFlows.length === 0) {
      toast({ title: 'Select at least one module', description: 'Choose one or more workflows to include in this scheme draft.', variant: 'destructive' });
      return;
    }
    const selectedMasters = availableMasterOptions.filter((master) => selectedMasterKeys.includes(master.key));
    const mergedMasters = [...selectedMasters];
    uploadedMasters.forEach((master) => {
      const index = mergedMasters.findIndex((item) => item.key === master.key);
      if (index >= 0) mergedMasters[index] = master;
      else mergedMasters.push(master);
    });
    const selectedMlis = mlis.filter((mli) => selectedMliIds.includes(mli.id));
    const copiedOrBlank = source ? {
      ...source,
      id: initialDraft.id,
      code: '',
      slug: '',
      name: `${source.name} copy`,
      status: 'draft' as const,
      displayOrder: schemes.length + 1,
      lastUpdated: new Date().toISOString(),
      documents: [...source.documents],
      sections: source.sections.map((section) => ({ ...section })),
      fields: [...(source.fields || [])],
      inputChannels: (source.inputChannels || createDefaultSchemeInputChannels()).map((channel) => ({ ...channel })),
    } : initialDraft;
    const base = filterSchemeToModules(copiedOrBlank, selectedFlows);
    setDraft({
      ...base,
      masters: mergedMasters,
      mlis: selectedMlis.map((mli) => ({ id: mli.id, bankName: mli.bankName, bankSector: mli.bankSector, status: mli.status })),
    });
    setSetupComplete(true);
    toast({
      title: setupMode === 'copy' ? 'Scheme copy setup applied' : 'Scheme setup ready',
      description: `${mergedMasters.length} master lists and ${selectedMlis.length} MLIs selected. Complete the scheme details and save.`,
    });
  };

  const applyAdditionalModules = () => {
    const selected = addableSchemeModules.filter((module) => selectedAddModuleKeys.includes(module.key));
    if (!selected.length) {
      toast({ title: 'Select at least one module', description: 'Choose one or more modules to add to this scheme.', variant: 'destructive' });
      return;
    }
    const workflows = selected.map((module) => module.flow);
    setDraft((previous) => addSchemeModules(previous, workflows));
    setSelectedAddModuleKeys([]);
    setIsAddModulesOpen(false);
    toast({
      title: 'Modules added to the scheme draft',
      description: `${workflows.join(', ')} added. Add their fields and validation rules, then save or publish the scheme.`,
    });
  };

  const handleAdditionalMasterUpload = async (file: File | undefined) => {
    if (!file) return;
    try {
      const parsed = await parseMasterUpload(file);
      setDraft((previous) => {
        const existing = previous.masters || [];
        const merged = [...existing];
        parsed.forEach((master) => {
          const index = merged.findIndex((item) => item.key === master.key);
          if (index >= 0) merged[index] = master;
          else merged.push(master);
        });
        return { ...previous, masters: merged };
      });
      setUploadedMasters(parsed);
      setUploadedMasterFileName(file.name);
      toast({ title: 'Additional master data loaded', description: `${parsed.length} master list${parsed.length === 1 ? '' : 's'} added from ${file.name}.` });
    } catch (error) {
      toast({ title: 'Master upload could not be read', description: error instanceof Error ? error.message : 'Use the documented JSON or CSV format.', variant: 'destructive' });
    }
  };

  const handleSave = (status: 'draft' | 'published') => {
    if (!draft.code || !draft.name) {
      toast({ title: 'Validation Error', description: 'Code and Name are required.', variant: 'destructive' });
      return;
    }

    const finalSlug = draft.code.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const assignedIds = new Set((draft.mlis || []).map((mli) => mli.id));
    const updated = {
      ...draft,
      mlis: mlis
        .filter((mli) => assignedIds.has(mli.id))
        .map((mli) => ({ id: mli.id, bankName: mli.bankName, bankSector: mli.bankSector, status: mli.status })),
      slug: finalSlug,
      status,
      lastUpdated: new Date().toISOString(),
    };

    if (isNew) {
      addScheme(updated);
      void saveApiCollectionConfig(updated.code, {
        publicationStatus: 'draft',
        definition: {
          schemeCode: updated.code,
          workflows: updated.sections.find((section) => section.title === 'Operational workflows')?.items?.map((item: { title?: string }) => item.title || '').filter(Boolean),
          fields: updated.fields?.map((field) => ({ key: field.key, label: field.label, type: field.type, requirement: field.requirement, description: field.description, flow: field.flow })),
          inputChannels: updated.inputChannels?.map((channel) => ({ label: channel.label, type: channel.type, enabled: channel.enabled, workflows: channel.workflows })),
        },
      }).catch(() => {
        toast({ title: 'API template needs a retry', description: 'The scheme was saved, but its draft API modules could not be generated while the API server was unavailable.', variant: 'destructive' });
      });
    } else {
      updateScheme(updated.id, updated);
      try {
        appendGeneratedWorkflowModules(updated.code, {
          schemeCode: updated.code,
          workflows: getConfiguredSchemeModuleOptions(updated).map((module) => module.flow),
          fields: updated.fields?.map((field) => ({
            key: field.key,
            label: field.label,
            type: field.type,
            requirement: field.requirement,
            description: field.description,
            flow: field.flow,
          })),
          inputChannels: updated.inputChannels?.map((channel) => ({
            label: channel.label,
            type: channel.type,
            enabled: channel.enabled,
            workflows: channel.workflows,
          })),
        });
      } catch (error) {
        toast({
          title: 'Scheme saved; API modules need attention',
          description: error instanceof Error ? error.message : 'Could not add generated module drafts to the API Collection.',
          variant: 'destructive',
        });
      }
    }

    toast({ 
      title: 'Success', 
      description: `Scheme successfully ${status === 'published' ? 'published' : 'saved as draft'}.` 
    });
    setLocation('/admin');
  };

  const updateDraftMliAssignments = (selectedIds: Set<string>) => {
    setDraft((previous) => ({
      ...previous,
      mlis: mlis
        .filter((mli) => selectedIds.has(mli.id))
        .map((mli) => ({ id: mli.id, bankName: mli.bankName, bankSector: mli.bankSector, status: mli.status })),
    }));
  };

  const toggleDraftMli = (mliId: string, assigned: boolean) => {
    const nextIds = new Set(assignedMliIds);
    if (assigned) nextIds.add(mliId);
    else nextIds.delete(mliId);
    updateDraftMliAssignments(nextIds);
  };

  const handleModuleValidationsChange = async (moduleValidations: NonNullable<Scheme['moduleValidations']>) => {
    setDraft((previous) => ({ ...previous, moduleValidations }));
    if (isNew) {
      toast({ title: 'Rule not in the database yet', description: 'Save or publish this new scheme to store its rules.' });
      return;
    }
    try {
      await saveModuleValidations(draft.id, moduleValidations);
      toast({ title: 'Module rules saved', description: 'The database now has this list of rules.' });
    } catch (error) {
      toast({
        title: 'Module rules were not saved',
        description: `${error instanceof Error ? error.message : 'The database refused the change.'} If the rule uses new fields, save the scheme first.`,
        variant: 'destructive',
      });
    }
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

  const openNewField = () => {
    setEditingField({
      id: `field-${Math.random().toString(36).substr(2, 9)}`,
      key: '',
      label: '',
      type: 'Text',
      requirement: 'Optional',
      description: '',
      validation: '',
      flow: '',
      rules: {},
    });
    setIsFieldDialogOpen(true);
  };

  const saveField = () => {
    if (!editingField?.key.trim() || !editingField.label.trim()) {
      toast({ title: 'Validation Error', description: 'Field key and label are required.', variant: 'destructive' });
      return;
    }
    const duplicate = (draft.fields || []).some((field) => field.id !== editingField.id && field.key.toLowerCase() === editingField.key.trim().toLowerCase());
    if (duplicate) {
      toast({ title: 'Field key already exists', description: 'Use a unique key for this scheme field.', variant: 'destructive' });
      return;
    }
    const nextField = { ...editingField, key: editingField.key.trim(), label: editingField.label.trim() };
    setDraft((previous) => {
      const fields = previous.fields || [];
      return { ...previous, fields: fields.some((field) => field.id === nextField.id) ? fields.map((field) => field.id === nextField.id ? nextField : field) : [...fields, nextField] };
    });
    setIsFieldDialogOpen(false);
    setEditingField(null);
  };

  const openNewMaster = () => {
    setEditingMaster({
      id: `master-${Math.random().toString(36).substr(2, 9)}`,
      key: '',
      label: '',
      description: '',
      source: 'Custom scheme master',
      versionDate: new Date().toISOString().slice(0, 10),
      values: [{ code: '', label: '', active: true }],
    });
    setIsMasterDialogOpen(true);
  };

  const saveMaster = () => {
    if (!editingMaster?.key.trim() || !editingMaster.label.trim()) {
      toast({ title: 'Validation Error', description: 'Master key and label are required.', variant: 'destructive' });
      return;
    }
    const values = editingMaster.values.filter((value) => value.code.trim() && value.label.trim()).map((value) => ({ ...value, code: value.code.trim(), label: value.label.trim() }));
    if (values.length === 0) {
      toast({ title: 'Add at least one master value', description: 'Each master must have a code and label before it can be saved.', variant: 'destructive' });
      return;
    }
    const duplicate = (draft.masters || []).some((master) => master.id !== editingMaster.id && master.key.toLowerCase() === editingMaster.key.trim().toLowerCase());
    if (duplicate) {
      toast({ title: 'Master key already exists', description: 'Use a unique key for this master data list.', variant: 'destructive' });
      return;
    }
    const nextMaster = { ...editingMaster, key: editingMaster.key.trim(), label: editingMaster.label.trim(), values };
    setDraft((previous) => {
      const masters = previous.masters || [];
      return { ...previous, masters: masters.some((master) => master.id === nextMaster.id) ? masters.map((master) => master.id === nextMaster.id ? nextMaster : master) : [...masters, nextMaster] };
    });
    setIsMasterDialogOpen(false);
    setEditingMaster(null);
  };

  const updateInputChannel = (id: string, patch: Partial<SchemeInputChannel>) => {
    setDraft((previous) => ({
      ...previous,
      inputChannels: (previous.inputChannels || createDefaultSchemeInputChannels()).map((channel) => channel.id === id ? { ...channel, ...patch } : channel),
    }));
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
          {(!isNew || setupComplete) && (
            <>
              <Button variant="outline" onClick={() => handleSave('draft')} className="gap-2">
                <Save className="w-4 h-4" /> Save as Draft
              </Button>
              <Button onClick={() => handleSave('published')} className="gap-2 bg-primary">
                <Check className="w-4 h-4" /> Publish
              </Button>
            </>
          )}
        </div>
      </div>

      {isNew && !setupComplete ? (
        <SchemeSetupStep
          schemes={schemes}
          mlis={mlis}
          masterOptions={availableMasterOptions}
          codeMasterStatus={codeMasterStatus}
          setupMode={setupMode}
          setSetupMode={setSetupMode}
          setupSourceCode={setupSourceCode}
          setSetupSourceCode={setSetupSourceCode}
          moduleOptions={availableSetupModules}
          selectedModuleKeys={selectedModuleKeys}
          setSelectedModuleKeys={setSelectedModuleKeys}
          selectedMasterKeys={selectedMasterKeys}
          setSelectedMasterKeys={setSelectedMasterKeys}
          selectedMliIds={selectedMliIds}
          setSelectedMliIds={setSelectedMliIds}
          uploadedMasterFileName={uploadedMasterFileName}
          onUpload={handleAdditionalMasterUpload}
          onContinue={applySchemeSetup}
        />
      ) : (
      <div className="bg-white rounded-xl shadow-sm border">
        <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
          <div className="border-b px-6 py-2 bg-muted/10">
            <TabsList className="bg-transparent space-x-2">
              <TabsTrigger value="basic" className="data-[state=active]:bg-white data-[state=active]:shadow-sm">Basic Info</TabsTrigger>
              <TabsTrigger value="sections" className="data-[state=active]:bg-white data-[state=active]:shadow-sm">Sections & Content</TabsTrigger>
              <TabsTrigger value="schema" className="data-[state=active]:bg-white data-[state=active]:shadow-sm">Fields & Masters</TabsTrigger>
              <TabsTrigger value="validations" className="data-[state=active]:bg-white data-[state=active]:shadow-sm">Module Validations</TabsTrigger>
              <TabsTrigger value="inputs" className="data-[state=active]:bg-white data-[state=active]:shadow-sm">Input Options</TabsTrigger>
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

          <TabsContent value="schema" className="p-6 m-0 border-0 focus-visible:ring-0">
            <div className="mb-6 rounded-xl border border-blue-100 bg-blue-50/60 p-4 text-sm leading-6 text-blue-900">
              <Database className="mr-2 inline h-4 w-4" />
              Add scheme-specific fields and master values here. These definitions are saved with the scheme and can be used later to generate Excel/XML layouts without creating a new page.
            </div>
            {!isNew && (
              <Card className="mb-6 border-slate-200">
                <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-semibold text-foreground">Modules in this scheme</h3>
                      <Badge variant="outline">{configuredSchemeModules.length} configured</Badge>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {configuredSchemeModules.length
                        ? configuredSchemeModules.map((module) => <Badge key={module.key} variant="secondary">{module.flow}</Badge>)
                        : <span className="text-sm text-muted-foreground">No modules configured yet.</span>}
                    </div>
                    <p className="mt-3 max-w-3xl text-xs leading-5 text-muted-foreground">
                      Existing modules stay in place. After adding a module, add its fields and validation rules. Generated API modules with fields are added as drafts; review and publish them from API Collection before MLI use.
                    </p>
                  </div>
                  <Button
                    type="button"
                    data-testid="button-add-scheme-modules"
                    variant="outline"
                    className="shrink-0 gap-2"
                    onClick={() => { setSelectedAddModuleKeys([]); setIsAddModulesOpen(true); }}
                    disabled={!addableSchemeModules.length}
                  >
                    <Plus className="h-4 w-4" />Add modules
                  </Button>
                </CardContent>
              </Card>
            )}
            {draft.dataTables?.length ? <div className="mb-6 rounded-xl border border-sky-200 bg-sky-50 p-4"><div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-semibold text-sky-950">Legacy schema mapping</p><p className="text-xs text-sky-800">{draft.dataTables.length} tables · {(draft.fields || []).filter((field) => field.sourceTable).length} mapped response fields</p></div><div className="mt-3 flex flex-wrap gap-2">{draft.dataTables.map((table) => <span key={table.name} className="rounded-md border border-sky-200 bg-white px-2 py-1 text-[11px] text-sky-900"><code>{table.name}</code> · {table.workflow}</span>)}</div><p className="mt-3 text-xs leading-5 text-sky-800">Local MySQL creates these tables automatically. Mapped legacy modules write to their physical table and the shared response index; additional modules write to the shared index. Scheme copies receive isolated physical table names.</p>{draft.internalTables?.length ? <p className="mt-2 text-xs leading-5 text-sky-800">Internal tables are reference-only and are not included in MLI forms: {draft.internalTables.join(', ')}.</p> : null}</div> : null}
            <div className="grid gap-6 xl:grid-cols-[1.2fr_0.8fr]">
              <Card className="overflow-hidden border-border/60">
                <div className="flex items-center justify-between border-b bg-slate-50/70 p-4">
                  <div><h3 className="font-semibold text-foreground">Transaction fields</h3><p className="mt-1 text-xs text-muted-foreground">Define fields once, then associate them with a workflow and optional master list.</p></div>
                  <Button onClick={openNewField} size="sm" className="gap-2"><ListPlus className="h-4 w-4" />Add field</Button>
                </div>
                <div className="p-4">
                  {(draft.fields || []).length === 0 ? (
                    <div className="rounded-lg border-2 border-dashed py-12 text-center"><ListPlus className="mx-auto h-8 w-8 text-slate-300" /><p className="mt-3 font-medium text-slate-700">No custom fields yet</p><p className="mt-1 text-sm text-muted-foreground">Add a field for New CG, disbursement, claims, recovery, reports, or any future workflow.</p><Button onClick={openNewField} variant="outline" size="sm" className="mt-4 gap-2"><Plus className="h-4 w-4" />Add first field</Button></div>
                  ) : (
                    <div className="space-y-3">
                      {(draft.fields || []).map((field) => (
                        <div key={field.id} className="flex items-start gap-3 rounded-lg border p-3">
                          <div className="mt-0.5 rounded-md bg-primary/10 p-2 text-primary"><ListPlus className="h-4 w-4" /></div>
                          <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><p className="font-semibold text-slate-800">{field.label}</p><Badge variant="outline" className="text-[10px]">{field.requirement}</Badge><Badge variant="secondary" className="text-[10px]">{field.type}</Badge></div><p className="mt-1 text-xs text-slate-500"><code>{field.key}</code>{field.flow ? ` · ${field.flow}` : ''}{field.masterKey ? ` · master: ${field.masterKey}` : ''}{field.sourceTable && field.sourceColumn ? ` · source: ${field.sourceTable}.${field.sourceColumn}` : ''}</p>{field.description && <p className="mt-1 text-xs text-slate-500">{field.description}</p>}</div>
                          <div className="flex gap-1"><Button variant="ghost" size="icon" onClick={() => { setEditingField(field); setIsFieldDialogOpen(true); }} aria-label={`Edit ${field.label}`}><Pencil className="h-4 w-4" /></Button><Button variant="ghost" size="icon" className="text-destructive" onClick={() => setDraft((previous) => ({ ...previous, fields: (previous.fields || []).filter((item) => item.id !== field.id) }))} aria-label={`Delete ${field.label}`}><Trash2 className="h-4 w-4" /></Button></div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </Card>

              <Card className="overflow-hidden border-border/60">
                <div className="flex items-center justify-between border-b bg-slate-50/70 p-4">
                  <div><h3 className="font-semibold text-foreground">Master data</h3><p className="mt-1 text-xs text-muted-foreground">Create custom code lists and maintain their version date.</p></div>
                  <Button onClick={openNewMaster} size="sm" className="gap-2"><Database className="h-4 w-4" />Add master</Button>
                </div>
                <div className="p-4">
                  {(draft.masters || []).length === 0 ? (
                    <div className="rounded-lg border-2 border-dashed py-12 text-center"><Database className="mx-auto h-8 w-8 text-slate-300" /><p className="mt-3 font-medium text-slate-700">No custom masters yet</p><p className="mt-1 text-sm text-muted-foreground">Add values such as product type, borrower category, district, or status.</p><Button onClick={openNewMaster} variant="outline" size="sm" className="mt-4 gap-2"><Plus className="h-4 w-4" />Add first master</Button></div>
                  ) : (
                    <div className="space-y-3">
                      {(draft.masters || []).map((master) => (
                        <div key={master.id} className="rounded-lg border p-3"><div className="flex items-start gap-3"><div className="mt-0.5 rounded-md bg-emerald-50 p-2 text-emerald-600"><Database className="h-4 w-4" /></div><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><p className="font-semibold text-slate-800">{master.label}</p><Badge variant="outline" className="text-[10px]">{master.values.length} values</Badge></div><p className="mt-1 text-xs text-slate-500"><code>{master.key}</code> · {master.source} · {master.versionDate}</p></div><div className="flex gap-1"><Button variant="ghost" size="icon" onClick={() => { setEditingMaster(master); setIsMasterDialogOpen(true); }} aria-label={`Edit ${master.label}`}><Pencil className="h-4 w-4" /></Button><Button variant="ghost" size="icon" className="text-destructive" onClick={() => setDraft((previous) => ({ ...previous, masters: (previous.masters || []).filter((item) => item.id !== master.id) }))} aria-label={`Delete ${master.label}`}><Trash2 className="h-4 w-4" /></Button></div></div><div className="mt-3 flex flex-wrap gap-1.5">{master.values.slice(0, 8).map((value) => <span key={value.code} className={`rounded bg-slate-50 px-2 py-1 text-[11px] ${value.active ? 'text-slate-600' : 'text-slate-400 line-through'}`}><code>{value.code}</code> · {value.label}</span>)}{master.values.length > 8 && <span className="px-2 py-1 text-[11px] text-slate-400">+{master.values.length - 8} more</span>}</div></div>
                      ))}
                    </div>
                  )}
                </div>
              </Card>
            </div>
          </TabsContent>

          <TabsContent value="validations" className="p-6 m-0 border-0 focus-visible:ring-0">
            <ModuleValidationEditor
              scheme={draft}
              fields={draft.fields || []}
              validations={draft.moduleValidations || []}
              onChange={handleModuleValidationsChange}
            />
          </TabsContent>

          <TabsContent value="inputs" className="p-6 m-0 border-0 focus-visible:ring-0">
            <div className="mb-6 rounded-xl border border-indigo-100 bg-indigo-50/60 p-4 text-sm leading-6 text-indigo-900">
              <ListPlus className="mr-2 inline h-4 w-4" />
              Choose how this scheme accepts each workflow. You can enable form-based entry, bulk Excel upload, or both for the same scheme. The settings are stored with the scheme and can be changed later.
            </div>
            <div className="grid gap-6 xl:grid-cols-2">
              {(draft.inputChannels || createDefaultSchemeInputChannels()).map((channel) => (
                <Card key={channel.id} className={`overflow-hidden border-2 ${channel.enabled ? 'border-primary/30' : 'border-slate-200'}`}>
                  <div className="flex items-start justify-between gap-4 border-b bg-slate-50/70 p-5">
                    <div className="flex items-start gap-3"><div className={`rounded-lg p-2.5 ${channel.type === 'form' ? 'bg-blue-50 text-primary' : 'bg-emerald-50 text-emerald-600'}`}><ListPlus className="h-5 w-5" /></div><div><h3 className="font-semibold text-slate-900">{channel.type === 'form' ? 'Form-based entry' : 'Bulk Excel upload'}</h3><p className="mt-1 text-xs leading-5 text-slate-500">{channel.type === 'form' ? 'A guided screen for entering and validating one record at a time.' : 'An Excel template for validating and processing many records in one upload.'}</p></div></div>
                    <label className="flex items-center gap-2 text-xs font-semibold text-slate-700"><input type="checkbox" checked={channel.enabled} onChange={(event) => updateInputChannel(channel.id, { enabled: event.target.checked })} className="h-4 w-4 accent-primary" />Enabled</label>
                  </div>
                  <div className="space-y-4 p-5">
                    <div className="grid gap-4 sm:grid-cols-2"><div><Label htmlFor={`${channel.id}-label`}>Option label</Label><Input id={`${channel.id}-label`} value={channel.label} onChange={(event) => updateInputChannel(channel.id, { label: event.target.value })} placeholder={channel.type === 'form' ? 'Form-based entry' : 'Bulk Excel upload'} className="mt-1.5" /></div><div><Label htmlFor={`${channel.id}-workflows`}>Workflow coverage</Label><Input id={`${channel.id}-workflows`} value={channel.workflows} onChange={(event) => updateInputChannel(channel.id, { workflows: event.target.value })} placeholder="New CG, Disbursement, Claims" className="mt-1.5" /></div></div>
                    {channel.type === 'bulkExcel' && <div className="grid gap-4 sm:grid-cols-3"><div><Label htmlFor={`${channel.id}-file`}>Template file name</Label><Input id={`${channel.id}-file`} value={channel.templateFileName || ''} onChange={(event) => updateInputChannel(channel.id, { templateFileName: event.target.value })} placeholder={`${draft.code || 'SCHEME'}_upload.xlsx`} className="mt-1.5" /></div><div><Label htmlFor={`${channel.id}-sheet`}>Sheet name</Label><Input id={`${channel.id}-sheet`} value={channel.sheetName || ''} onChange={(event) => updateInputChannel(channel.id, { sheetName: event.target.value })} placeholder="Sheet1" className="mt-1.5" /></div><div><Label htmlFor={`${channel.id}-header`}>Header row</Label><Input id={`${channel.id}-header`} type="number" min="1" value={channel.headerRow ?? 1} onChange={(event) => updateInputChannel(channel.id, { headerRow: Number(event.target.value) || 1 })} className="mt-1.5" /></div></div>}
                    {channel.type === 'bulkExcel' && <div><Label htmlFor={`${channel.id}-maxrows`}>Maximum rows per upload</Label><Input id={`${channel.id}-maxrows`} type="number" min="1" value={channel.maxRows ?? 5000} onChange={(event) => updateInputChannel(channel.id, { maxRows: Number(event.target.value) || 1 })} className="mt-1.5 max-w-xs" /></div>}
                    <div className="grid gap-4 sm:grid-cols-2"><div><Label>Validation behavior</Label><Select value={channel.validationMode} onValueChange={(value: SchemeInputValidationMode) => updateInputChannel(channel.id, { validationMode: value })}><SelectTrigger className="mt-1.5"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="strict">Strict · block invalid records</SelectItem><SelectItem value="warn">Warn · allow review before submit</SelectItem></SelectContent></Select></div><div><Label>Channel type</Label><div className="mt-1.5 flex h-10 items-center rounded-md border border-input bg-slate-50 px-3 text-sm text-slate-600">{channel.type === 'form' ? 'Form-based entry' : 'Bulk Excel upload'}</div></div></div>
                    <div><Label htmlFor={`${channel.id}-notes`}>Instructions / notes</Label><Textarea id={`${channel.id}-notes`} value={channel.notes} onChange={(event) => updateInputChannel(channel.id, { notes: event.target.value })} placeholder="Explain who uses this option and what happens after submission." className="mt-1.5 min-h-[84px] resize-none" /></div>
                  </div>
                </Card>
              ))}
            </div>
            <div className="mt-6 rounded-lg border border-slate-200 bg-white p-4 text-xs leading-5 text-slate-500"><strong className="text-slate-700">Customizable per scheme:</strong> enable only the channels the scheme needs, assign different workflow coverage to each channel, and change the Excel template settings without changing application code.</div>
          </TabsContent>

          <TabsContent value="documents" className="p-6 m-0 border-0 focus-visible:ring-0">
            <div className="text-center py-12 border-2 border-dashed rounded-lg bg-muted/10 max-w-4xl">
              <p className="text-muted-foreground">Document management is coming soon.</p>
            </div>
          </TabsContent>

          <TabsContent value="mlis" className="p-6 m-0 border-0 focus-visible:ring-0">
            <Card className="max-w-4xl overflow-hidden border-border/60">
              <CardContent className="space-y-4 p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="font-semibold text-foreground">Map MLIs to this scheme</h3>
                    <p className="mt-1 text-sm text-muted-foreground">Choose which registered institutions can access this scheme in the MLI workspace.</p>
                  </div>
                  <Badge variant="outline">{selectedMliCount} of {mlis.length} mapped</Badge>
                </div>

                <div className="flex flex-col gap-2 sm:flex-row">
                  <div className="relative min-w-0 flex-1">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      aria-label="Search MLIs"
                      data-testid="input-scheme-mli-search"
                      value={mliSearch}
                      onChange={(event) => setMliSearch(event.target.value)}
                      placeholder="Search institution, MLI ID or sector"
                      className="pl-9"
                    />
                  </div>
                  <Button
                    type="button"
                    data-testid="button-select-all-scheme-mlis"
                    variant="outline"
                    onClick={() => updateDraftMliAssignments(new Set(mlis.map((mli) => mli.id)))}
                    disabled={!mlis.length || selectedMliCount === mlis.length}
                  >
                    Select all MLIs
                  </Button>
                  <Button
                    type="button"
                    data-testid="button-clear-scheme-mlis"
                    variant="outline"
                    onClick={() => updateDraftMliAssignments(new Set())}
                    disabled={!selectedMliCount}
                  >
                    Clear all
                  </Button>
                </div>

                <div className="max-h-[420px] overflow-y-auto rounded-lg border border-border" aria-label="Registered MLI assignments">
                  {visibleMlis.length ? visibleMlis.map((mli) => {
                    const assigned = assignedMliIds.has(mli.id);
                    return (
                      <label
                        key={mli.id}
                        data-testid={`row-scheme-mli-${mli.id}`}
                        className={`flex cursor-pointer items-start gap-3 border-b border-border p-3 last:border-b-0 transition-colors ${assigned ? 'bg-primary/5' : 'hover:bg-muted/40'}`}
                      >
                        <input
                          type="checkbox"
                          data-testid={`checkbox-scheme-mli-${mli.id}`}
                          checked={assigned}
                          onChange={(event) => toggleDraftMli(mli.id, event.target.checked)}
                          className="mt-1 h-4 w-4 accent-primary"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block font-medium text-foreground">{mli.bankName}</span>
                          <span className="mt-0.5 block text-xs text-muted-foreground">{mli.mliCode} · {mli.bankSector}</span>
                        </span>
                        <Badge variant={mli.status === 'active' ? 'success' : 'secondary'} className="capitalize">{mli.status}</Badge>
                      </label>
                    );
                  }) : mlis.length ? (
                    <p className="p-6 text-center text-sm text-muted-foreground">No MLIs match this search.</p>
                  ) : (
                    <p className="p-6 text-center text-sm text-muted-foreground">No MLIs are registered yet. Add institutions from MLI management, then return here to map them.</p>
                  )}
                </div>
                <p className="text-xs leading-5 text-muted-foreground">Assignments use the same scheme access records as MLI management. Save as Draft or Publish to apply these changes.</p>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </div>
      )}

      <Dialog open={isAddModulesOpen} onOpenChange={(open) => { setIsAddModulesOpen(open); if (!open) setSelectedAddModuleKeys([]); }}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Add modules to {draft.code || 'this scheme'}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-muted-foreground">Choose additional workflows. Existing modules will remain unchanged.</p>
              <div className="flex items-center gap-3">
                <Badge variant="outline">{selectedAddModuleKeys.length} selected</Badge>
                <button
                  type="button"
                  className="text-xs font-semibold text-primary hover:underline"
                  onClick={() => setSelectedAddModuleKeys(addableSchemeModules.map((module) => module.key))}
                >
                  Select all
                </button>
                <button
                  type="button"
                  className="text-xs font-semibold text-slate-500 hover:underline"
                  onClick={() => setSelectedAddModuleKeys([])}
                >
                  Clear
                </button>
              </div>
            </div>
            <div className="grid max-h-[55vh] gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
              {addableSchemeModules.map((module) => {
                const selected = selectedAddModuleKeys.includes(module.key);
                return (
                  <label
                    key={module.key}
                    data-testid={`option-add-scheme-module-${module.key}`}
                    className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 ${selected ? 'border-primary bg-primary/5' : 'border-slate-200'}`}
                  >
                    <input
                      type="checkbox"
                      checked={selected}
                      onChange={() => setSelectedAddModuleKeys((current) =>
                        selected ? current.filter((key) => key !== module.key) : [...current, module.key],
                      )}
                      className="mt-1 h-4 w-4 accent-primary"
                    />
                    <span>
                      <span className="block font-medium text-slate-800">{module.flow}</span>
                      <span className="mt-1 block text-xs text-slate-500">{module.description}</span>
                    </span>
                  </label>
                );
              })}
              {!addableSchemeModules.length && (
                <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground sm:col-span-2">
                  All available standard modules are already included.
                </p>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setIsAddModulesOpen(false)}>Cancel</Button>
            <Button type="button" onClick={applyAdditionalModules} disabled={!selectedAddModuleKeys.length}>
              Add selected modules
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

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

      <Dialog open={isFieldDialogOpen} onOpenChange={setIsFieldDialogOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader><DialogTitle>{editingField?.id && (draft.fields || []).some((field) => field.id === editingField.id) ? 'Edit transaction field' : 'Add transaction field'}</DialogTitle></DialogHeader>
          {editingField && <div className="grid gap-4 py-4">
            <div className="grid gap-4 sm:grid-cols-2"><div><Label htmlFor="field-key">Field key</Label><Input id="field-key" value={editingField.key} onChange={(event) => setEditingField({ ...editingField, key: event.target.value.replace(/\s/g, '').toLowerCase() })} placeholder="e.g. projecttype" className="mt-1.5" /><p className="mt-1 text-[11px] text-muted-foreground">Stable identifier used in generated layouts.</p></div><div><Label htmlFor="field-label">Display label</Label><Input id="field-label" value={editingField.label} onChange={(event) => setEditingField({ ...editingField, label: event.target.value })} placeholder="Project type" className="mt-1.5" /></div></div>
            {editingField.sourceTable && editingField.sourceColumn && <p className="rounded-md border border-blue-100 bg-blue-50 px-3 py-2 text-xs text-blue-800">Legacy schema mapping: <code>{editingField.sourceTable}.{editingField.sourceColumn}</code> ({editingField.sourceType}).</p>}
            <div className="grid gap-4 sm:grid-cols-2"><div><Label>Data type</Label><Select value={editingField.type} onValueChange={(value: SchemeFieldType) => setEditingField({ ...editingField, type: value, masterKey: value === 'List' ? editingField.masterKey : undefined })}><SelectTrigger className="mt-1.5"><SelectValue /></SelectTrigger><SelectContent>{(['Text', 'Long Text', 'Alphanumeric', 'Email', 'Phone', 'Number', 'Decimal', 'Currency', 'Percentage', 'Date', 'DateTime', 'List', 'Boolean', 'File'] as SchemeFieldType[]).map((value) => <SelectItem key={value} value={value}>{value}</SelectItem>)}</SelectContent></Select></div><div><Label>Requirement rule</Label><Select value={editingField.requirement} onValueChange={(value: SchemeFieldRequirement) => setEditingField({ ...editingField, requirement: value })}><SelectTrigger className="mt-1.5"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="Mandatory">Mandatory · always required</SelectItem><SelectItem value="Optional">Optional · may be blank</SelectItem><SelectItem value="Conditional">Conditional · required when a rule matches</SelectItem></SelectContent></Select></div></div>
            <div className="grid gap-4 sm:grid-cols-2"><div><Label htmlFor="field-flow">Workflow / layout</Label><Input id="field-flow" list="scheme-workflow-options" value={editingField.flow} onChange={(event) => setEditingField({ ...editingField, flow: event.target.value })} placeholder="Choose a module or enter a new one" className="mt-1.5" /><datalist id="scheme-workflow-options">{schemeWorkflowOptions.map((flow) => <option key={flow} value={flow} />)}</datalist><p className="mt-1 text-[11px] text-muted-foreground">Use an existing module name to attach this field to that module.</p></div><div><Label>Master data source</Label><Select value={editingField.masterKey || 'none'} onValueChange={(value) => setEditingField({ ...editingField, masterKey: value === 'none' ? undefined : value })} disabled={editingField.type !== 'List'}><SelectTrigger className="mt-1.5"><SelectValue placeholder="No master" /></SelectTrigger><SelectContent><SelectItem value="none">No master</SelectItem><SelectItem value="mli-bank-codes">Active MLI registry bank codes</SelectItem>{(draft.masters || []).map((master) => <SelectItem key={master.key} value={master.key}>{master.label} ({master.key})</SelectItem>)}</SelectContent></Select></div></div>
            {editingField.requirement === 'Conditional' && <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-4"><p className="text-xs font-semibold uppercase tracking-[0.08em] text-amber-800">Conditional requirement rule</p><p className="mt-1 text-xs leading-5 text-amber-700">This field becomes mandatory only when the selected condition is true.</p><div className="mt-3 grid gap-3 sm:grid-cols-3"><div><Label htmlFor="condition-field">When field</Label><Input id="condition-field" value={editingField.rules?.conditionField || ''} onChange={(event) => setEditingField({ ...editingField, rules: { ...editingField.rules, conditionField: event.target.value } })} placeholder="e.g. accountstatus" className="mt-1.5 bg-white" /></div><div><Label>Operator</Label><Select value={editingField.rules?.conditionOperator || 'equals'} onValueChange={(value: SchemeConditionOperator) => setEditingField({ ...editingField, rules: { ...editingField.rules, conditionOperator: value } })}><SelectTrigger className="mt-1.5 bg-white"><SelectValue /></SelectTrigger><SelectContent>{([['equals', 'equals'], ['notEquals', 'does not equal'], ['notEmpty', 'is not empty'], ['empty', 'is empty'], ['greaterThan', 'is greater than'], ['lessThan', 'is less than'], ['contains', 'contains']] as [SchemeConditionOperator, string][]).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent></Select></div><div><Label htmlFor="condition-value">Expected value</Label><Input id="condition-value" value={editingField.rules?.conditionValue || ''} disabled={['notEmpty', 'empty'].includes(editingField.rules?.conditionOperator || '')} onChange={(event) => setEditingField({ ...editingField, rules: { ...editingField.rules, conditionValue: event.target.value } })} placeholder="e.g. Y" className="mt-1.5 bg-white disabled:bg-slate-100" /></div></div></div>}
            <div><Label htmlFor="field-description">Description</Label><Textarea id="field-description" value={editingField.description} onChange={(event) => setEditingField({ ...editingField, description: event.target.value })} placeholder="What this field captures" className="mt-1.5 h-20" /></div>
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4"><p className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-600">Field validation</p><div className="mt-3 grid gap-3 sm:grid-cols-2"><div><Label htmlFor="field-min">Minimum</Label><Input id="field-min" value={editingField.rules?.min || ''} onChange={(event) => setEditingField({ ...editingField, rules: { ...editingField.rules, min: event.target.value } })} placeholder="Length or numeric minimum" className="mt-1.5 bg-white" /></div><div><Label htmlFor="field-max">Maximum</Label><Input id="field-max" value={editingField.rules?.max || ''} onChange={(event) => setEditingField({ ...editingField, rules: { ...editingField.rules, max: event.target.value } })} placeholder="Length or numeric maximum" className="mt-1.5 bg-white" /></div><div><Label htmlFor="field-pattern">Pattern / regular expression</Label><Input id="field-pattern" value={editingField.rules?.pattern || ''} onChange={(event) => setEditingField({ ...editingField, rules: { ...editingField.rules, pattern: event.target.value } })} placeholder="Optional pattern, e.g. ^[A-Z]{5}" className="mt-1.5 bg-white" /></div><div><Label htmlFor="field-error">Validation error message</Label><Input id="field-error" value={editingField.rules?.errorMessage || ''} onChange={(event) => setEditingField({ ...editingField, rules: { ...editingField.rules, errorMessage: event.target.value } })} placeholder="Shown when the value is invalid" className="mt-1.5 bg-white" /></div></div><div className="mt-3"><Label htmlFor="field-validation">Additional validation note</Label><Input id="field-validation" value={editingField.validation} onChange={(event) => setEditingField({ ...editingField, validation: event.target.value })} placeholder="Allowed codes, date format, or business rule" className="mt-1.5 bg-white" /></div><p className="mt-3 text-[11px] leading-5 text-slate-500">Use module-level validations for conditions that combine fields or inspect previous responses. This field editor only configures the current field’s format and range.</p></div>
          </div>}
          <DialogFooter><Button variant="outline" onClick={() => setIsFieldDialogOpen(false)}>Cancel</Button><Button onClick={saveField}>Save field</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={isMasterDialogOpen} onOpenChange={setIsMasterDialogOpen}>
        <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
          <DialogHeader><DialogTitle>{editingMaster?.id && (draft.masters || []).some((master) => master.id === editingMaster.id) ? 'Edit master data' : 'Add master data'}</DialogTitle></DialogHeader>
          {editingMaster && <div className="grid gap-4 py-4">
            <div className="grid gap-4 sm:grid-cols-2"><div><Label htmlFor="master-key">Master key</Label><Input id="master-key" value={editingMaster.key} onChange={(event) => setEditingMaster({ ...editingMaster, key: event.target.value.replace(/\s/g, '').toLowerCase() })} placeholder="e.g. projecttype" className="mt-1.5" /></div><div><Label htmlFor="master-label">Master label</Label><Input id="master-label" value={editingMaster.label} onChange={(event) => setEditingMaster({ ...editingMaster, label: event.target.value })} placeholder="Project type" className="mt-1.5" /></div></div>
            <div className="grid gap-4 sm:grid-cols-2"><div><Label htmlFor="master-source">Source / owner</Label><Input id="master-source" value={editingMaster.source} onChange={(event) => setEditingMaster({ ...editingMaster, source: event.target.value })} placeholder="Custom scheme master or official workbook" className="mt-1.5" /></div><div><Label htmlFor="master-version">Version date</Label><Input id="master-version" type="date" value={editingMaster.versionDate} onChange={(event) => setEditingMaster({ ...editingMaster, versionDate: event.target.value })} className="mt-1.5" /></div></div>
            <div><Label htmlFor="master-description">Description</Label><Textarea id="master-description" value={editingMaster.description} onChange={(event) => setEditingMaster({ ...editingMaster, description: event.target.value })} placeholder="When this master should be used" className="mt-1.5 h-20" /></div>
            <div className="flex items-center justify-between border-b pb-2"><div><Label className="text-base">Master values</Label><p className="text-xs text-muted-foreground">Codes are stored with labels and can be deactivated without deleting historical values.</p></div><Button type="button" variant="outline" size="sm" onClick={() => setEditingMaster({ ...editingMaster, values: [...editingMaster.values, { code: '', label: '', active: true }] })}><Plus className="mr-2 h-4 w-4" />Add value</Button></div>
            <div className="space-y-2">{editingMaster.values.map((value: SchemeMasterValue, index) => <div key={`${editingMaster.id}-${index}`} className="grid grid-cols-[0.7fr_1fr_auto_auto] items-center gap-2"><Input aria-label={`Code ${index + 1}`} value={value.code} onChange={(event) => { const values = [...editingMaster.values]; values[index] = { ...values[index], code: event.target.value }; setEditingMaster({ ...editingMaster, values }); }} placeholder="Code" /><Input aria-label={`Label ${index + 1}`} value={value.label} onChange={(event) => { const values = [...editingMaster.values]; values[index] = { ...values[index], label: event.target.value }; setEditingMaster({ ...editingMaster, values }); }} placeholder="Label" /><label className="flex items-center gap-1 text-xs text-slate-500"><input type="checkbox" checked={value.active} onChange={(event) => { const values = [...editingMaster.values]; values[index] = { ...values[index], active: event.target.checked }; setEditingMaster({ ...editingMaster, values }); }} />Active</label><Button type="button" variant="ghost" size="icon" className="text-destructive" onClick={() => setEditingMaster({ ...editingMaster, values: editingMaster.values.filter((_, itemIndex) => itemIndex !== index) })} aria-label={`Remove value ${index + 1}`}><Trash2 className="h-4 w-4" /></Button></div>)}</div>
          </div>}
          <DialogFooter><Button variant="outline" onClick={() => setIsMasterDialogOpen(false)}>Cancel</Button><Button onClick={saveMaster}>Save master</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </AdminLayout>
  );
}

interface SchemeSetupStepProps {
  schemes: Scheme[];
  mlis: ManagedMLI[];
  masterOptions: SchemeMasterDefinition[];
  codeMasterStatus: 'loading' | 'ready' | 'error';
  setupMode: 'new' | 'copy';
  setSetupMode: (mode: 'new' | 'copy') => void;
  setupSourceCode: string;
  setSetupSourceCode: (code: string) => void;
  moduleOptions: ReturnType<typeof getSchemeModuleOptions>;
  selectedModuleKeys: string[];
  setSelectedModuleKeys: (keys: string[]) => void;
  selectedMasterKeys: string[];
  setSelectedMasterKeys: (keys: string[]) => void;
  selectedMliIds: string[];
  setSelectedMliIds: (ids: string[]) => void;
  uploadedMasterFileName: string;
  onUpload: (file: File | undefined) => void;
  onContinue: () => void;
}

function SchemeSetupStep({
  schemes,
  mlis,
  masterOptions,
  codeMasterStatus,
  setupMode,
  setSetupMode,
  setupSourceCode,
  setSetupSourceCode,
  moduleOptions,
  selectedModuleKeys,
  setSelectedModuleKeys,
  selectedMasterKeys,
  setSelectedMasterKeys,
  selectedMliIds,
  setSelectedMliIds,
  uploadedMasterFileName,
  onUpload,
  onContinue,
}: SchemeSetupStepProps) {
  const sourceScheme = schemes.find((scheme) => scheme.code === setupSourceCode);
  const toggle = (items: string[], value: string, setter: (next: string[]) => void) => {
    setter(items.includes(value) ? items.filter((item) => item !== value) : [...items, value]);
  };

  return (
    <Card className="overflow-hidden">
      <div className="border-b bg-slate-50/70 p-6">
        <p className="text-xs font-semibold uppercase tracking-[0.12em] text-primary">Step 1 of 2</p>
        <h2 className="mt-2 text-xl font-bold text-slate-950">Prepare this scheme</h2>
        <p className="mt-1 max-w-3xl text-sm leading-6 text-slate-600">Choose whether to start from a blank scheme or copy an existing scheme. Reusable master data and participating MLIs are selected here before the scheme editor opens.</p>
      </div>
      <CardContent className="space-y-8 p-6">
        <div>
          <Label className="text-xs font-bold uppercase tracking-wider text-slate-500">Starting point</Label>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            {[
              { value: 'new' as const, title: 'Start a new scheme', description: 'Create the scheme details from a clean draft and select shared data below.' },
              { value: 'copy' as const, title: 'Copy an existing scheme', description: 'Bring over its sections, fields, input settings, and selected master lists as a starting point.' },
            ].map((option) => (
              <button key={option.value} type="button" onClick={() => setSetupMode(option.value)} className={`rounded-xl border p-4 text-left transition-colors ${setupMode === option.value ? 'border-primary bg-primary/5 ring-1 ring-primary/20' : 'border-slate-200 hover:border-primary/40'}`}>
                <p className="font-semibold text-slate-900">{option.title}</p>
                <p className="mt-1 text-sm leading-5 text-slate-500">{option.description}</p>
              </button>
            ))}
          </div>
        </div>

        {setupMode === 'copy' && (
          <div className="max-w-xl">
            <Label htmlFor="copy-source">Scheme to copy</Label>
            <Select value={setupSourceCode} onValueChange={setSetupSourceCode}>
              <SelectTrigger id="copy-source" className="mt-1.5"><SelectValue placeholder="Choose an existing scheme" /></SelectTrigger>
              <SelectContent>{schemes.map((scheme) => <SelectItem key={scheme.code} value={scheme.code}>{scheme.code} · {scheme.name}</SelectItem>)}</SelectContent>
            </Select>
            {sourceScheme && <p className="mt-2 text-xs text-slate-500">This copy currently contains {sourceScheme.masters?.length || 0} custom master lists, {sourceScheme.fields?.length || 0} fields, and {sourceScheme.mlis?.length || 0} scheme-linked MLIs.</p>}
          </div>
        )}

        <div>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <Label className="text-xs font-bold uppercase tracking-wider text-slate-500">Modules to include now</Label>
              <p className="mt-1 max-w-3xl text-sm leading-5 text-slate-500">
                {setupMode === 'copy'
                  ? 'All modules from the source are selected. Remove any workflows you do not want in this copy.'
                  : 'Choose the workflows to configure first. You can add more modules to this scheme later.'}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <Badge variant="outline">{selectedModuleKeys.length} selected</Badge>
              <button type="button" className="text-xs font-semibold text-primary hover:underline" onClick={() => setSelectedModuleKeys(moduleOptions.map((module) => module.key))}>Select all</button>
              <button type="button" className="text-xs font-semibold text-slate-500 hover:underline" onClick={() => setSelectedModuleKeys([])}>Clear</button>
            </div>
          </div>
          <div className="mt-4 grid max-h-72 gap-2 overflow-y-auto pr-1 md:grid-cols-2">
            {moduleOptions.map((module) => (
              <label key={module.key} className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 ${selectedModuleKeys.includes(module.key) ? 'border-primary bg-primary/5' : 'border-slate-200'}`}>
                <input
                  type="checkbox"
                  checked={selectedModuleKeys.includes(module.key)}
                  onChange={() => toggle(selectedModuleKeys, module.key, setSelectedModuleKeys)}
                  className="mt-1 h-4 w-4 accent-primary"
                />
                <span>
                  <span className="block font-medium text-slate-800">{module.flow}</span>
                  <span className="mt-1 block text-xs text-slate-500">{module.description}</span>
                </span>
              </label>
            ))}
          </div>
          {selectedModuleKeys.length === 0 && <p className="mt-2 text-xs font-medium text-amber-700">Select at least one module to continue.</p>}
        </div>

        <div>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div><Label className="text-xs font-bold uppercase tracking-wider text-slate-500">Master data needed in this scheme</Label><p className="mt-1 text-sm text-slate-500">Select from official workspace masters and master lists already used by other schemes.</p></div>
            <Badge variant="outline">{selectedMasterKeys.length} selected</Badge>
          </div>
          {codeMasterStatus === 'loading' ? <p className="mt-4 rounded-lg bg-slate-50 p-4 text-sm text-slate-500">Loading official master data…</p> : masterOptions.length === 0 ? <p className="mt-4 rounded-lg border-2 border-dashed p-5 text-sm text-slate-500">No reusable master lists are available yet. Upload additional master data below or create one in the scheme editor.</p> : (
            <div className="mt-4 grid max-h-72 gap-2 overflow-y-auto pr-1 md:grid-cols-2">
              {masterOptions.map((master) => (
                <label key={master.key} className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 ${selectedMasterKeys.includes(master.key) ? 'border-primary bg-primary/5' : 'border-slate-200'}`}>
                  <input type="checkbox" checked={selectedMasterKeys.includes(master.key)} onChange={() => toggle(selectedMasterKeys, master.key, setSelectedMasterKeys)} className="mt-1 h-4 w-4 accent-primary" />
                  <span><span className="block font-medium text-slate-800">{master.label}</span><span className="mt-1 block text-xs text-slate-500">{master.key} · {master.values.length} values · {master.source}</span></span>
                </label>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-emerald-100 bg-emerald-50/50 p-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div><Label className="text-xs font-bold uppercase tracking-wider text-emerald-800">Upload additional master data</Label><p className="mt-1 max-w-2xl text-sm leading-5 text-emerald-900/70">Upload a JSON file containing an array of master objects, or a CSV with columns masterKey, masterLabel, code, label, and active. Uploaded lists are merged into this new scheme.</p></div>
            <label className="inline-flex cursor-pointer items-center rounded-md border border-emerald-200 bg-white px-3 py-2 text-sm font-semibold text-emerald-800 hover:bg-emerald-50"><span>Choose file</span><input type="file" accept=".json,.csv,application/json,text/csv" className="sr-only" onChange={(event) => onUpload(event.target.files?.[0])} /></label>
          </div>
          {uploadedMasterFileName && <p className="mt-3 text-xs font-medium text-emerald-800">Loaded: {uploadedMasterFileName}</p>}
        </div>

        <div>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div><Label className="text-xs font-bold uppercase tracking-wider text-slate-500">MLIs for this scheme</Label><p className="mt-1 text-sm text-slate-500">Use existing MLIs from the central MLI registry. New MLIs can be created from MLI management.</p></div>
            <Badge variant="outline">{selectedMliIds.length} selected</Badge>
          </div>
          <div className="mt-4 grid gap-2 md:grid-cols-2">
            {mlis.map((mli) => (
              <label key={mli.id} className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 ${selectedMliIds.includes(mli.id) ? 'border-primary bg-primary/5' : 'border-slate-200'}`}>
                <input type="checkbox" checked={selectedMliIds.includes(mli.id)} onChange={() => toggle(selectedMliIds, mli.id, setSelectedMliIds)} className="mt-1 h-4 w-4 accent-primary" />
                <span><span className="block font-medium text-slate-800">{mli.bankName}</span><span className="mt-1 block text-xs text-slate-500">MLI ID {mli.mliCode} · {mli.bankSector} · {mli.status}</span></span>
              </label>
            ))}
          </div>
          {mlis.length === 0 && <p className="mt-4 rounded-lg border-2 border-dashed p-5 text-sm text-slate-500">No existing MLIs found. Continue without a mapping, then add lenders in MLI management.</p>}
        </div>

        <div className="flex justify-end border-t pt-5">
          <Button onClick={onContinue} disabled={selectedModuleKeys.length === 0} className="gap-2">Continue to scheme details <span aria-hidden>→</span></Button>
        </div>
      </CardContent>
    </Card>
  );
}

async function parseMasterUpload(file: File): Promise<SchemeMasterDefinition[]> {
  const text = await file.text();
  if (file.name.toLowerCase().endsWith('.csv')) {
    const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    if (lines.length < 2) throw new Error('The CSV needs a header row and at least one value row.');
    const headers = lines[0].split(',').map((header) => header.trim().toLowerCase());
    const index = (name: string) => headers.indexOf(name);
    const keyIndex = index('masterkey');
    const masterLabelIndex = index('masterlabel');
    const codeIndex = index('code');
    const labelIndex = index('label');
    if ([keyIndex, masterLabelIndex, codeIndex, labelIndex].some((value) => value < 0)) throw new Error('CSV headers must include masterKey, masterLabel, code, and label.');
    const groups = new Map<string, SchemeMasterDefinition>();
    lines.slice(1).forEach((line, rowIndex) => {
      const cells = line.split(',').map((cell) => cell.trim());
      const key = cells[keyIndex];
      const code = cells[codeIndex];
      const label = cells[labelIndex];
      if (!key || !code || !label) return;
      const existing = groups.get(key) || { id: `upload-${key}`, key, label: cells[masterLabelIndex] || key, description: 'Uploaded additional scheme master data.', source: file.name, versionDate: new Date().toISOString().slice(0, 10), values: [] };
      existing.values.push({ code, label, active: cells[index('active')]?.toLowerCase() !== 'false' });
      groups.set(key, existing);
      if (rowIndex === lines.length - 2 && groups.size === 0) throw new Error('No valid master rows were found.');
    });
    return Array.from(groups.values());
  }
  const parsed = JSON.parse(text) as unknown;
  const masters = Array.isArray(parsed) ? parsed : (parsed as { masters?: unknown })?.masters;
  if (!Array.isArray(masters) || masters.length === 0) throw new Error('JSON must contain an array of master objects or a masters array.');
  return masters.map((item, index) => {
    const master = item as Partial<SchemeMasterDefinition>;
    if (!master.key || !master.label || !Array.isArray(master.values) || master.values.length === 0) throw new Error(`Master ${index + 1} needs key, label, and values.`);
    return {
      id: master.id || `upload-${master.key}`,
      key: master.key,
      label: master.label,
      description: master.description || 'Uploaded additional scheme master data.',
      source: master.source || file.name,
      versionDate: master.versionDate || new Date().toISOString().slice(0, 10),
      values: master.values.map((value) => ({ code: value.code, label: value.label, active: value.active !== false })),
    };
  });
}
