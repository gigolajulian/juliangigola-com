/* The workbench, the Leads desk and the proofs desk load their own rules (admin.css), so public pages never carry them. */
import "../styles/admin.css";
import { ForgetPastedKeys } from "@/components/admin/forget-pasted-keys";

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <ForgetPastedKeys />
      {children}
    </>
  );
}
