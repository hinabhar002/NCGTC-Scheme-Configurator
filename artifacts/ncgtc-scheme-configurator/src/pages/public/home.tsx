import { useState, useMemo } from 'react';
import { Link } from 'wouter';
import { Search, ChevronRight, FileText, Building2 } from 'lucide-react';
import { PublicLayout } from '@/components/layouts';
import { useStore } from '@/store';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';

export default function Home() {
  const { schemes } = useStore();
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState('all');

  const publishedSchemes = useMemo(() => schemes.filter(s => s.status === 'published'), [schemes]);

  const filteredSchemes = useMemo(() => {
    return publishedSchemes.filter(s => {
      const matchesSearch = s.name.toLowerCase().includes(searchQuery.toLowerCase()) || 
                            s.code.toLowerCase().includes(searchQuery.toLowerCase()) ||
                            s.shortDescription.toLowerCase().includes(searchQuery.toLowerCase());
      const matchesTab = activeTab === 'all' || s.productGroup.toLowerCase().replace(' ', '-') === activeTab;
      return matchesSearch && matchesTab;
    }).sort((a, b) => a.displayOrder - b.displayOrder);
  }, [publishedSchemes, searchQuery, activeTab]);

  return (
    <PublicLayout>
      {/* Hero Section */}
      <section className="bg-primary text-white py-20 relative overflow-hidden">
        <div className="absolute inset-0 opacity-10 bg-[radial-gradient(circle_at_center,_var(--tw-gradient-stops))] from-white via-transparent to-transparent pointer-events-none" />
        <div className="container mx-auto px-4 relative z-10 text-center max-w-3xl">
          <h1 className="text-4xl md:text-5xl font-bold mb-6 tracking-tight">
            Trust & Growth through <span className="text-secondary">Guaranteed</span> Credit
          </h1>
          <p className="text-lg md:text-xl text-primary-foreground/90 mb-10">
            Explore active guarantee schemes facilitating credit flow to priority sectors, SMEs, and educational institutions across India.
          </p>
          
          <div className="relative max-w-2xl mx-auto">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground w-5 h-5" />
            <Input 
              type="text" 
              placeholder="Search schemes by name, code, or keyword..." 
              className="h-14 pl-12 pr-4 rounded-full text-base bg-white text-foreground shadow-lg border-0 focus-visible:ring-secondary focus-visible:ring-offset-2"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
        </div>
      </section>

      {/* Directory Section */}
      <section className="py-16 container mx-auto px-4">
        <div className="flex flex-col md:flex-row justify-between items-center mb-8 gap-4">
          <h2 className="text-2xl font-bold text-foreground">Active Schemes</h2>
          <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full md:w-auto">
            <TabsList className="w-full md:w-auto grid grid-cols-3">
              <TabsTrigger value="all">All Schemes</TabsTrigger>
              <TabsTrigger value="product-i">Product I</TabsTrigger>
              <TabsTrigger value="product-ii">Product II</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>

        {filteredSchemes.length === 0 ? (
          <div className="text-center py-20 bg-muted/30 rounded-2xl border border-dashed border-muted-foreground/30">
            <FileText className="w-12 h-12 text-muted-foreground mx-auto mb-4 opacity-50" />
            <h3 className="text-lg font-medium text-foreground mb-2">No schemes found</h3>
            <p className="text-muted-foreground">We couldn't find any published schemes matching your search criteria.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredSchemes.map(scheme => (
              <Link key={scheme.id} href={`/schemes/${scheme.slug}`} className="group flex flex-col bg-white rounded-xl border shadow-sm hover:shadow-md transition-all hover:border-primary/30 h-full overflow-hidden">
                <div className="p-6 flex flex-col flex-1">
                  <div className="flex justify-between items-start mb-4">
                    <Badge variant="secondary" className="font-bold tracking-wide">
                      {scheme.code}
                    </Badge>
                    <Badge variant="outline" className="text-muted-foreground bg-muted/50 border-transparent">
                      {scheme.productGroup}
                    </Badge>
                  </div>
                  <h3 className="text-xl font-bold text-foreground mb-3 group-hover:text-primary transition-colors line-clamp-2">
                    {scheme.name}
                  </h3>
                  <p className="text-muted-foreground text-sm line-clamp-3 mb-6 flex-1">
                    {scheme.shortDescription}
                  </p>
                  
                  <div className="flex items-center justify-between mt-auto pt-4 border-t">
                    <div className="flex items-center text-xs text-muted-foreground gap-1.5">
                      <Building2 className="w-3.5 h-3.5" />
                      <span>{scheme.mlis?.length || 0} MLIs</span>
                    </div>
                    <div className="flex items-center text-sm font-medium text-primary gap-1 group-hover:gap-2 transition-all">
                      View details <ChevronRight className="w-4 h-4" />
                    </div>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
    </PublicLayout>
  );
}
