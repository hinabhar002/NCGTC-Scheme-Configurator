import { useState, useMemo } from 'react';
import { Link, useLocation } from 'wouter';
import { AdminLayout } from '@/components/layouts';
import { useStore } from '@/store';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Search, Plus, Edit2, Archive, Globe, FileText, MoreHorizontal } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"

export default function Dashboard() {
  const { schemes, updateScheme } = useStore();
  const [, setLocation] = useLocation();
  const [searchQuery, setSearchQuery] = useState('');

  const filteredSchemes = useMemo(() => {
    return schemes.filter(s => 
      s.name.toLowerCase().includes(searchQuery.toLowerCase()) || 
      s.code.toLowerCase().includes(searchQuery.toLowerCase())
    ).sort((a, b) => new Date(b.lastUpdated).getTime() - new Date(a.lastUpdated).getTime());
  }, [schemes, searchQuery]);

  const handleStatusChange = (id: string, newStatus: 'published' | 'archived' | 'draft') => {
    const scheme = schemes.find(s => s.id === id);
    if (scheme) {
      updateScheme(id, { ...scheme, status: newStatus, lastUpdated: new Date().toISOString() });
    }
  };

  return (
    <AdminLayout>
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-8 gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-foreground">Schemes</h1>
          <p className="text-muted-foreground mt-1">Manage and configure guarantee schemes.</p>
        </div>
        <Button onClick={() => setLocation('/admin/new')} className="gap-2">
          <Plus className="w-4 h-4" />
          Create Scheme
        </Button>
      </div>

      <div className="bg-white rounded-xl shadow-sm border overflow-hidden flex flex-col">
        <div className="p-4 border-b flex items-center gap-4 bg-muted/20">
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input 
              placeholder="Search by code or name..." 
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 bg-white"
            />
          </div>
        </div>

        <Table>
          <TableHeader>
            <TableRow className="bg-muted/20">
              <TableHead className="w-[100px]">Code</TableHead>
              <TableHead>Name</TableHead>
              <TableHead className="hidden md:table-cell">Product Group</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="hidden lg:table-cell text-right">Last Updated</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredSchemes.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="h-32 text-center text-muted-foreground">
                  No schemes found.
                </TableCell>
              </TableRow>
            ) : (
              filteredSchemes.map((scheme) => (
                <TableRow key={scheme.id} className="group">
                  <TableCell className="font-medium">
                    {scheme.code}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-col">
                      <span className="font-medium text-foreground">{scheme.name}</span>
                      <span className="text-xs text-muted-foreground hidden sm:inline-block line-clamp-1 truncate max-w-[300px]">
                        {scheme.shortDescription}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell className="hidden md:table-cell">
                    <span className="text-sm text-muted-foreground">{scheme.productGroup}</span>
                  </TableCell>
                  <TableCell>
                    <Badge 
                      variant={
                        scheme.status === 'published' ? 'success' : 
                        scheme.status === 'draft' ? 'warning' : 'secondary'
                      }
                      className="capitalize"
                    >
                      {scheme.status}
                    </Badge>
                  </TableCell>
                  <TableCell className="hidden lg:table-cell text-right text-sm text-muted-foreground tabular-nums">
                    {new Date(scheme.lastUpdated).toLocaleDateString()}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-2">
                      <Button 
                        variant="ghost" 
                        size="icon" 
                        onClick={() => setLocation(`/admin/schemes/${scheme.code}/edit`)}
                        className="h-8 w-8 text-muted-foreground hover:text-primary"
                      >
                        <Edit2 className="w-4 h-4" />
                        <span className="sr-only">Edit</span>
                      </Button>
                      
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground">
                            <MoreHorizontal className="w-4 h-4" />
                            <span className="sr-only">More options</span>
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-48">
                          <DropdownMenuLabel>Actions</DropdownMenuLabel>
                          <DropdownMenuItem asChild>
                            <Link href={`/schemes/${scheme.slug}`} target="_blank" className="cursor-pointer w-full flex items-center gap-2">
                              <Globe className="w-4 h-4" /> View public page
                            </Link>
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          {scheme.status !== 'published' && (
                            <DropdownMenuItem onClick={() => handleStatusChange(scheme.id, 'published')} className="text-green-600 cursor-pointer">
                              <Globe className="w-4 h-4 mr-2" /> Publish
                            </DropdownMenuItem>
                          )}
                          {scheme.status !== 'draft' && (
                            <DropdownMenuItem onClick={() => handleStatusChange(scheme.id, 'draft')} className="text-yellow-600 cursor-pointer">
                              <FileText className="w-4 h-4 mr-2" /> Move to Draft
                            </DropdownMenuItem>
                          )}
                          {scheme.status !== 'archived' && (
                            <DropdownMenuItem onClick={() => handleStatusChange(scheme.id, 'archived')} className="text-muted-foreground cursor-pointer">
                              <Archive className="w-4 h-4 mr-2" /> Archive
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </AdminLayout>
  );
}
