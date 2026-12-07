import { StaffLayout } from "@/components/staff/StaffLayout";

/** Everything under here needs a signed-in staff member. */
export default function StaffGroupLayout({ children }: LayoutProps<"/">) {
  return <StaffLayout>{children}</StaffLayout>;
}
