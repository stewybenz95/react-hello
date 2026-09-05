import React, { useState } from "react";
import { OrderProvider } from "../context/OrderContext.jsx";
import Header from "./Header.jsx";
import Landing from "./Landing.jsx";
import ClientApplication from "./ClientApplication.jsx";
import RetatrutideProduct from "./RetatrutideProduct.jsx";
import OrderRequest from "./OrderRequest.jsx";

const Home = () => {
	const [view, setView] = useState("landing");

	const renderView = () => {
		switch (view) {
			case "apply":
				return <ClientApplication onNavigate={setView} />;
			case "catalog":
				return <RetatrutideProduct onNavigate={setView} />;
			case "order":
				return <OrderRequest onNavigate={setView} />;
			case "landing":
			default:
				return <Landing onNavigate={setView} />;
		}
	};

	return (
		<OrderProvider>
			<Header view={view} onNavigate={setView} />
			{renderView()}
			<footer className="bxp-footer text-center py-3">
				<small>
					Bio X Performance &mdash; Sports &amp; Performance Research
					Division. For licensed research institution use only.
				</small>
			</footer>
		</OrderProvider>
	);
};

export default Home;
