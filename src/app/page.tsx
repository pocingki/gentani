import { Navbar } from "@/components/layout/Navbar";
import { Footer } from "@/components/layout/Footer";
import { Hero } from "@/components/sections/Hero";
import { About } from "@/components/sections/About";
import { VisionMission } from "@/components/sections/VisionMission";
import { FocusAreas } from "@/components/sections/FocusAreas";
import { Programs } from "@/components/sections/Programs";
import { IpitIntro } from "@/components/sections/IpitIntro";
import { HowItWorks } from "@/components/sections/HowItWorks";
import { Collaboration } from "@/components/sections/Collaboration";
import { FinalCta } from "@/components/sections/FinalCta";

export default function Home() {
  return (
    <>
      <Navbar />
      <main id="konten">
        <Hero />
        <About />
        <VisionMission />
        <FocusAreas />
        <Programs />
        <IpitIntro />
        <HowItWorks />
        <Collaboration />
        <FinalCta />
      </main>
      <Footer />
    </>
  );
}
