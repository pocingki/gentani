import type { Metadata } from "next";
import { IpitHero } from "@/components/sections/ipit/IpitHero";
import { IpitAbout } from "@/components/sections/ipit/IpitAbout";
import { YouthRole } from "@/components/sections/ipit/YouthRole";
import { Facilities } from "@/components/sections/ipit/Facilities";
import { JoinProcess } from "@/components/sections/ipit/JoinProcess";
import { BasicTerms } from "@/components/sections/ipit/BasicTerms";
import { IpitFinalCta } from "@/components/sections/ipit/IpitFinalCta";

export const metadata: Metadata = {
  title: "IPIT — Platform Digital Pemuda dan Petani | GENTANI",
  description:
    "IPIT adalah platform digital GENTANI yang menghubungkan generasi muda dengan petani melalui pendataan, pendampingan, dan pengembangan usaha pertanian.",
  alternates: { canonical: "/ipit" },
};

export default function IpitPage() {
  return (
    <>
      <IpitHero />
      <IpitAbout />
      <YouthRole />
      <Facilities />
      <JoinProcess />
      <BasicTerms />
      <IpitFinalCta />
    </>
  );
}
