import { Route, Switch, Router as WouterRouter } from "wouter"
import { StoreProvider } from "@/store"
import Home from "@/pages/public/home"
import SchemeDetail from "@/pages/public/scheme-detail"
import Dashboard from "@/pages/admin/dashboard"
import Configurator from "@/pages/admin/configurator"
import OperationsPage from "@/pages/admin/operations"
import ELGenerator from "@/pages/admin/el-generator"
import SchemeLibrary from "@/pages/admin/scheme-library"
import ApiCollection from "@/pages/admin/api-collection"
import MliManagement from "@/pages/admin/mli-management"
import MasterDataPage from "@/pages/admin/master-data"
import StaffAccountsPage from "@/pages/admin/staff-accounts"
import MliModule from "@/pages/public/mli-module"
import Login from "@/pages/public/login"
import MliPortal from "@/pages/mli-portal"
import HelpdeskPortal from "@/pages/it-helpdesk"
import { Toaster } from "@/components/ui/toaster"
import { TooltipProvider } from "@/components/ui/tooltip"

export default function App() {
  return (
    <StoreProvider>
      <TooltipProvider>
        <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, '')}>
          <Switch>
            <Route path="/" component={Home} />
            <Route path="/schemes/:slug" component={SchemeDetail} />
            <Route path="/mli/:schemeCode/:moduleId" component={MliModule} />
            <Route path="/login/:portal" component={Login} />
            <Route path="/mli-portal" component={MliPortal} />
            <Route path="/mli-portal/:schemeCode/:moduleId" component={MliPortal} />
            <Route path="/it-helpdesk" component={HelpdeskPortal} />
            <Route path="/admin" component={Dashboard} />
            <Route path="/admin/new" component={Configurator} />
            <Route path="/admin/el-generator" component={ELGenerator} />
            <Route path="/admin/template-library" component={SchemeLibrary} />
            <Route path="/admin/schemes/:code/edit" component={Configurator} />
            <Route path="/admin/disbursement" component={OperationsPage} />
            <Route path="/admin/npa-marking" component={OperationsPage} />
            <Route path="/admin/npa-standardization" component={OperationsPage} />
            <Route path="/admin/claims" component={OperationsPage} />
            <Route path="/admin/recovery" component={OperationsPage} />
            <Route path="/admin/reports" component={OperationsPage} />
            <Route path="/admin/submissions" component={OperationsPage} />
            <Route path="/admin/api-collection" component={ApiCollection} />
            <Route path="/admin/mli-management" component={MliManagement} />
            <Route path="/admin/master-data" component={MasterDataPage} />
            <Route path="/admin/staff-accounts" component={StaffAccountsPage} />
            <Route>
              <div className="flex flex-col items-center justify-center min-h-screen text-center px-4">
                <h1 className="text-4xl font-bold mb-2">404</h1>
                <p className="text-muted-foreground mb-6">Page not found</p>
                <a href="/" className="text-primary hover:underline">Return home</a>
              </div>
            </Route>
          </Switch>
        </WouterRouter>
        <Toaster />
      </TooltipProvider>
    </StoreProvider>
  )
}
