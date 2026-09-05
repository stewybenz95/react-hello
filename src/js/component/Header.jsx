import React, { useContext } from "react";
import PropTypes from "prop-types";
import { OrderContext } from "../context/OrderContext.jsx";

const Header = ({ view, onNavigate }) => {
	const { client, orderItems } = useContext(OrderContext);
	const itemCount = orderItems.reduce((sum, i) => sum + i.qty, 0);

	return (
		<nav className="navbar navbar-expand navbar-dark bxp-navbar">
			<div className="container">
				<a
					href="#"
					className="navbar-brand fw-bold"
					onClick={(e) => {
						e.preventDefault();
						onNavigate(client ? "catalog" : "landing");
					}}
				>
					BIO X PERFORMANCE <span className="bxp-brand-accent">SPORTS</span>
				</a>
				<div className="d-flex align-items-center gap-3">
					{client && view !== "apply" && (
						<span className="text-white-50 small d-none d-sm-inline">
							{client.institution}
						</span>
					)}
					{client && (
						<a
							href="#"
							className="btn btn-outline-light btn-sm"
							onClick={(e) => {
								e.preventDefault();
								onNavigate("order");
							}}
						>
							<i className="fas fa-file-invoice me-1"></i>
							Order ({itemCount})
						</a>
					)}
				</div>
			</div>
		</nav>
	);
};

Header.propTypes = {
	view: PropTypes.string.isRequired,
	onNavigate: PropTypes.func.isRequired
};

export default Header;
