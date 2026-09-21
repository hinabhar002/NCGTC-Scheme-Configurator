import { useRoute } from 'wouter';
import { useStore } from '@/store';
import { PublicLayout } from '@/components/layouts';
import { Badge } from '@/components/ui/badge';
import { ArrowLeft, CheckCircle2, FileText, Calendar, Building2, HelpCircle, ClipboardPenLine, FileSpreadsheet } from 'lucide-react';
import { Link } from 'wouter';
import { SchemeSection } from '@/store/schema';

export default function SchemeDetail() {
  const [, params] = useRoute('/schemes/:slug');
  const { schemes } = useStore();
  
  const scheme = schemes.find(s => s.slug === params?.slug && s.status === 'published');

  if (!scheme) {
    return (
      <PublicLayout>
        <div className="container mx-auto px-4 py-20 text-center">
          <h2 className="text-2xl font-bold mb-4">Scheme Not Found</h2>
          <p className="text-muted-foreground mb-8">The scheme you are looking for does not exist or is not published.</p>
          <Link href="/" className="inline-flex items-center justify-center whitespace-nowrap rounded-md text-sm font-medium ring-offset-background transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 bg-primary text-primary-foreground hover:bg-primary/90 h-10 px-4 py-2">
            Return to Directory
          </Link>
        </div>
      </PublicLayout>
    );
  }

  const renderSectionContent = (section: SchemeSection) => {
    switch (section.type) {
      case 'richText':
        return (
          <div className="prose prose-slate max-w-none">
            <p className="text-muted-foreground leading-relaxed">{section.description}</p>
          </div>
        );
      case 'featureCards':
      case 'coverage':
        return (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
            {section.items?.map((item, idx) => (
              <div key={idx} className="bg-muted/30 p-5 rounded-lg border border-border/50">
                <h4 className="font-semibold text-foreground mb-2 flex items-center gap-2">
                  <CheckCircle2 className="w-5 h-5 text-secondary" />
                  {item.title}
                </h4>
                <p className="text-sm text-muted-foreground">{item.description}</p>
              </div>
            ))}
          </div>
        );
      case 'eligibility':
        return (
          <ul className="space-y-3 mt-4">
            {section.items?.map((item, idx) => (
              <li key={idx} className="flex items-start gap-3">
                <div className="w-1.5 h-1.5 rounded-full bg-primary mt-2 flex-shrink-0" />
                <span className="text-muted-foreground">{typeof item === 'string' ? item : item.description || item.title}</span>
              </li>
            ))}
          </ul>
        );
      case 'faq':
        return (
          <div className="space-y-4 mt-4">
            {section.items?.map((item, idx) => (
              <div key={idx} className="border-b pb-4 last:border-0">
                <h4 className="font-medium text-foreground flex gap-2 items-start mb-2">
                  <HelpCircle className="w-5 h-5 text-primary flex-shrink-0" />
                  {item.title || item.question}
                </h4>
                <p className="text-sm text-muted-foreground pl-7">{item.description || item.answer}</p>
              </div>
            ))}
          </div>
        );
      case 'timeline':
        return (
          <div className="relative pl-4 mt-4 space-y-6 before:absolute before:inset-y-0 before:left-[11px] before:w-0.5 before:bg-border">
            {section.items?.map((item, idx) => (
              <div key={idx} className="relative pl-6">
                <div className="absolute left-[-17px] top-1 w-4 h-4 rounded-full bg-background border-2 border-primary" />
                <h4 className="font-semibold text-foreground">{item.title}</h4>
                <p className="text-sm text-muted-foreground mt-1">{item.description}</p>
              </div>
            ))}
          </div>
        );
      default:
        return (
          <p className="text-muted-foreground">{section.description}</p>
        );
    }
  };

  const visibleSections = scheme.sections.filter(s => s.visible).sort((a, b) => a.displayOrder - b.displayOrder);

  return (
    <PublicLayout>
      {/* Banner */}
      <div className="bg-primary text-white py-12 border-b border-primary-foreground/10 relative overflow-hidden">
        <div className="absolute right-0 top-0 w-1/3 h-full bg-secondary/10 skew-x-12 translate-x-16 pointer-events-none" />
        <div className="container mx-auto px-4 relative z-10">
          <Link href="/" className="inline-flex items-center gap-2 text-primary-foreground/70 hover:text-white mb-6 text-sm font-medium transition-colors">
            <ArrowLeft className="w-4 h-4" />
            Back to Directory
          </Link>
          <div className="flex flex-wrap items-center gap-3 mb-4">
            <Badge variant="secondary" className="text-sm px-3 py-1 shadow-sm">{scheme.code}</Badge>
            <Badge variant="outline" className="border-white/20 text-white hover:bg-white/10">{scheme.productGroup}</Badge>
            <span className="text-xs text-primary-foreground/70 flex items-center gap-1.5 ml-auto">
              <Calendar className="w-4 h-4" />
              Effective: {new Date(scheme.effectiveFrom).toLocaleDateString()}
            </span>
          </div>
          <h1 className="text-3xl md:text-5xl font-bold mb-4 max-w-4xl tracking-tight leading-tight">
            {scheme.name}
          </h1>
          <p className="text-lg text-primary-foreground/90 max-w-3xl leading-relaxed">
            {scheme.objective}
          </p>
        </div>
      </div>

      <div className="container mx-auto px-4 py-12 flex flex-col lg:flex-row gap-8">
        {/* Main Content */}
        <div className="flex-1 space-y-12">
          {visibleSections.length > 0 ? (
            visibleSections.map(section => (
              <section key={section.id} id={section.id} className="scroll-mt-24">
                <h3 className="text-2xl font-bold text-foreground mb-6 pb-2 border-b">
                  {section.title}
                </h3>
                {renderSectionContent(section)}
              </section>
            ))
          ) : (
            <div className="text-center py-20 bg-muted/20 rounded-xl border border-dashed">
              <p className="text-muted-foreground">Detailed sections are currently being configured.</p>
            </div>
          )}
        </div>

        {/* Sidebar */}
        <aside className="w-full lg:w-80 flex-shrink-0 space-y-6">
          <div className="bg-muted/30 rounded-xl p-6 border">
            <h4 className="font-bold text-foreground mb-4 flex items-center gap-2">
              <Building2 className="w-5 h-5 text-primary" />
              Participating MLIs
            </h4>
            {scheme.mlis && scheme.mlis.length > 0 ? (
              <div className="space-y-3">
                {scheme.mlis.slice(0, 5).map(mli => (
                  <div key={mli.id} className="text-sm flex flex-col">
                    <span className="font-medium text-foreground">{mli.bankName}</span>
                    <span className="text-xs text-muted-foreground">{mli.bankSector}</span>
                  </div>
                ))}
                {scheme.mlis.length > 5 && (
                  <Link href="#" className="text-sm text-primary font-medium hover:underline inline-block mt-2">
                    View all {scheme.mlis.length} MLIs
                  </Link>
                )}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">List of MLIs is being updated.</p>
            )}
          </div>

          <div className="bg-muted/30 rounded-xl p-6 border">
            <h4 className="font-bold text-foreground mb-4">Available submission options</h4>
            <div className="space-y-3">
              {(scheme.inputChannels || []).filter((channel) => channel.enabled).map((channel) => (
                <div key={channel.id} className="rounded-lg border bg-white p-3">
                  <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                    {channel.type === 'form' ? <ClipboardPenLine className="h-4 w-4 text-primary" /> : <FileSpreadsheet className="h-4 w-4 text-emerald-600" />}
                    {channel.label}
                  </div>
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">{channel.notes}</p>
                  {channel.workflows && <p className="mt-2 text-[11px] font-medium text-primary">Workflows: {channel.workflows}</p>}
                  {channel.type === 'bulkExcel' && (
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      {channel.templateFileName || 'Excel template'} · {channel.sheetName || 'Sheet1'} · up to {channel.maxRows || 5000} rows
                    </p>
                  )}
                </div>
              ))}
              {!(scheme.inputChannels || []).some((channel) => channel.enabled) && <p className="text-sm text-muted-foreground">Submission options are being configured.</p>}
            </div>
          </div>

          <div className="bg-muted/30 rounded-xl p-6 border">
            <h4 className="font-bold text-foreground mb-4 flex items-center gap-2">
              <FileText className="w-5 h-5 text-primary" />
              Documents & Forms
            </h4>
            {scheme.documents && scheme.documents.length > 0 ? (
              <div className="space-y-3">
                {scheme.documents.map(doc => (
                  <a key={doc.id} href={doc.fileUrl} target="_blank" rel="noreferrer" className="group flex items-start gap-3 text-sm p-2 rounded-md hover:bg-white transition-colors">
                    <FileText className="w-4 h-4 text-muted-foreground mt-0.5 group-hover:text-primary transition-colors" />
                    <div className="flex flex-col">
                      <span className="font-medium text-foreground group-hover:text-primary transition-colors">{doc.title}</span>
                      <span className="text-xs text-muted-foreground uppercase">{doc.documentType}</span>
                    </div>
                  </a>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">No circulars or documents available.</p>
            )}
          </div>
        </aside>
      </div>
    </PublicLayout>
  );
}
