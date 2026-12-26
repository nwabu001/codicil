import { useEffect, useState, type AnchorHTMLAttributes } from "react";
import { isAddress } from "viem";
import { short } from "./codicil";
import { Home } from "./pages/Home";
import { Privacy } from "./pages/Privacy";
import { Claim, FindWill } from "./pages/Claim";
import { MyWill } from "./pages/MyWill";
import { Try } from "./pages/Try";
import { Seal } from "./Seal";
import { useSession } from "./session";

function navigate(path: string) {
  history.pushState(null, "", path);
  dispatchEvent(new PopStateEvent("popstate"));
  scrollTo(0, 0);
}

export function Link({ href, onClick, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  return (
    <a
      href={href}
      onClick={(e) => {
        onClick?.(e);
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        navigate(href);
      }}
      {...rest}
    />
  );
}

function usePath() {
  const [path, setPath] = useState(location.pathname);
  useEffect(() => {
    const update = () => setPath(location.pathname);
    addEventListener("popstate", update);
    return () => removeEventListener("popstate", update);
  }, []);
  return path.replace(/\/+$/, "") || "/";
}

export function App() {
  const path = usePath();
  const { session, signOut } = useSession();
  const [, page, arg] = path.split("/");
  const nav = [
    ["/try", "Try it"],
    ["/will", "My will"],
    ["/claim", "Claim"],
    ["/privacy", "Who sees what"],
  ] as const;

  let body;
  if (path === "/") body = <Home />;
  else if (path === "/will") body = <MyWill />;
  else if (path === "/try") body = <Try />;
  else if (path === "/privacy") body = <Privacy />;
  else if (path === "/claim") body = <FindWill open={(owner) => navigate(`/claim/${owner}`)} />;
  else if (page === "claim" && arg && isAddress(arg)) body = <Claim key={arg} owner={arg} />;
  else
    body = (
      <section className="narrow">
        <h1>There is nothing at this address</h1>
        <p>
          If someone sent you a claim link, check that it was copied in full. Otherwise, <Link href="/">go home</Link>.
        </p>
      </section>
    );

  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      <header className="site">
        <Link href="/" className="brand"><Seal />Codicil</Link>
        <nav aria-label="Main">
          {nav.map(([href, label]) => (
            <Link key={href} href={href} aria-current={path.startsWith(href) ? "page" : undefined}>{label}</Link>
          ))}
        </nav>
        {session && (
          <button className="account" onClick={signOut} title="Disconnect this wallet">
            {short(session.address)}<span>Disconnect</span>
          </button>
        )}
      </header>
      <main id="main">{body}</main>
      <footer className="site">
        <p>Codicil runs on BNB Smart Chain testnet with test money. It is unaudited and is not legal advice.</p>
        <p>Encryption by the <a href="https://docs.zama.org/protocol">Zama Protocol</a>.</p>
      </footer>
    </>
  );
}
