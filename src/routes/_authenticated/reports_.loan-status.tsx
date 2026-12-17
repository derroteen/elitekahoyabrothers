import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { useAuth } from "@/lib/auth-context";
import { LoanStatusReportPage } from "@/components/LoanStatusReport";
import { PageSkeleton } from "@/components/loading-skeletons";

export const Route = createFileRoute("/_authenticated/reports_/loan-status")({
  component: LoanStatusReportRoute,
  head: () => ({ meta: [{ title: "Loan Status Report — EKB" }] }),
});

function LoanStatusReportRoute() {
  const { role, loading } = useAuth();
  const navigate = useNavigate();
  const allowed = role === "super_admin" || role === "admin" || role === "auditor";

  useEffect(() => {
    if (!loading && role && !allowed) navigate({ to: "/dashboard" });
  }, [loading, role, allowed, navigate]);

  if (loading || !role) return <PageSkeleton />;
  if (!allowed) return null;

  return <LoanStatusReportPage enabled={allowed} />;
}
