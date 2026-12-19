// Fallback 404 page linking shoppers and admins back to the public search page.
import { Link } from "react-router-dom";
import Card from "../components/Card.jsx";

export default function NotFoundPage() {
  return (
    <div className="mx-auto max-w-lg py-12">
      <Card className="p-8 text-center space-y-4">
        <p className="text-[13px] font-semibold uppercase tracking-wide text-[#0F766E] dark:text-[#5EEAD4]">
          404
        </p>
        <h1 className="text-[24px] font-bold text-[#1C1917] dark:text-[#F5F5F4]">Page not found</h1>
        <p className="text-[15px] text-[#57534E] dark:text-[#A8A29E]">
          The page you are looking for does not exist or may have moved.
        </p>
        <div className="pt-2">
          <Link
            to="/"
            className="inline-flex min-h-[44px] items-center justify-center rounded-[10px] bg-[#0F766E] px-5 text-[15px] font-medium text-white hover:bg-[#0D5D57]"
          >
            Back to StockSpot search
          </Link>
        </div>
      </Card>
    </div>
  );
}
