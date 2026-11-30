import { useSearchParams } from "react-router-dom";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";

export function AskContext({ path, symbolId }: { path: string; symbolId?: string }) {
  const [, setParams] = useSearchParams();
  return <Button variant="secondary" size="sm" onClick={() => setParams({ view: "ai", ai_path: path,
    ...(symbolId ? { ai_symbol: symbolId } : {}) })}><Sparkles aria-hidden/>Ask about this code</Button>;
}
