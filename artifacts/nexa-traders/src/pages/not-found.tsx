import { Card, CardContent } from '@/components/ui/card';
import { AlertCircle } from 'lucide-react';
import { Link } from 'wouter';

export default function NotFound() {
  return (
    <div className="min-h-screen w-full flex items-center justify-center bg-[#0D0E10] text-white px-4">
      <Card className="w-full max-w-md border border-[#303136] bg-[#1C1D21] rounded-xl shadow-lg">
        <CardContent className="pt-6 pb-6 space-y-4">
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-lg bg-[#F6465D]/15 border border-[#F6465D]/35 text-[#F6465D]">
              <AlertCircle className="h-5 w-5" />
            </div>
            <h1 className="text-xl font-bold text-white">
              404 Page Not Found
            </h1>
          </div>

          <p className="text-sm text-[#A6A8B0]">
            The page you are looking for does not exist or has been moved.
          </p>

          <Link
            href="/"
            className="inline-flex items-center justify-center rounded-lg bg-[#F7A600] px-4 py-2.5 text-sm font-semibold text-[#0D0E10] hover:bg-[#FFB800] transition-colors duration-200"
          >
            Return to Home
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}
