import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import App from "./App";
import { WorkflowBuilderPage } from "./pages/WorkflowBuilderPage";
import { PromptLogsPage } from "./pages/PromptLogsPage";
import { RagProjectsPage } from "./pages/RagProjectsPage";
import { AuthGate } from "./components/AuthGate";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

const root = document.getElementById("root");
if (!root) throw new Error("#root element not found");

const pathname = window.location.pathname;
const Page = pathname.startsWith("/workflow-builder")
  ? WorkflowBuilderPage
  : pathname.startsWith("/prompt-logs")
    ? PromptLogsPage
    : pathname.startsWith("/rag-projects")
      ? RagProjectsPage
    : App;

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <AuthGate><Page /></AuthGate>
    </QueryClientProvider>
  </StrictMode>,
);
