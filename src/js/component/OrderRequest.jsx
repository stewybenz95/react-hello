import React, { useContext, useState } from "react";
import PropTypes from "prop-types";
import { OrderContext } from "../context/OrderContext.jsx";

const ORDERS_EMAIL = "orders@bioxperformance.com";

const OrderRequest = ({ onNavigate }) => {
	const { client, orderItems, updateQty, removeItem, clearOrder } =
		useContext(OrderContext);
	const [submitted, setSubmitted] = useState(false);

	const total = orderItems.reduce((sum, i) => sum + i.price * i.qty, 0);

	const buildEmailBody = () => {
		const lines = orderItems.map(
			(i) => `- ${i.name} x${i.qty} @ $${i.price} = $${i.price * i.qty}`
		);
		return [
			`Institution: ${client.institution}`,
			`License #: ${client.licenseNumber}`,
			`Contact: ${client.contactName} (${client.email})`,
			`Shipping Address: ${client.shippingAddress}`,
			"",
			"Order Request:",
			...lines,
			"",
			`Total: $${total}`
		].join("\n");
	};

	const mailtoHref = `mailto:${ORDERS_EMAIL}?subject=${encodeURIComponent(
		`Order Request - ${client ? client.institution : ""}`
	)}&body=${encodeURIComponent(buildEmailBody())}`;

	const handleSubmit = () => {
		setSubmitted(true);
	};

	if (!client) {
		return (
			<div className="container py-5 text-center">
				<p>Please apply for client access before placing an order.</p>
				<button
					className="btn bxp-btn-primary"
					onClick={() => onNavigate("apply")}
				>
					Apply for Client Access
				</button>
			</div>
		);
	}

	if (submitted) {
		return (
			<div className="container py-5">
				<div className="row justify-content-center text-center">
					<div className="col-lg-7">
						<i className="fas fa-check-circle text-success mb-3 fa-3x"></i>
						<h3 className="fw-bold">Order Request Sent</h3>
						<p className="text-muted">
							Thanks, {client.contactName}. Your order request has been
							prepared for our team. We&rsquo;ll follow up at{" "}
							<strong>{client.email}</strong> with an invoice &mdash; no
							payment is due until then.
						</p>
						<button
							className="btn bxp-btn-primary mt-3"
							onClick={() => {
								clearOrder();
								onNavigate("catalog");
							}}
						>
							Continue Browsing
						</button>
					</div>
				</div>
			</div>
		);
	}

	return (
		<div className="container py-5">
			<div className="row justify-content-center">
				<div className="col-lg-8">
					<h2 className="fw-bold mb-4">Your Order Request</h2>

					{orderItems.length === 0 ? (
						<p className="text-muted">
							You haven&rsquo;t added anything yet.{" "}
							<a
								href="#"
								onClick={(e) => {
									e.preventDefault();
									onNavigate("catalog");
								}}
							>
								Browse the catalog
							</a>
							.
						</p>
					) : (
						<>
							<table className="table bxp-spec-table">
								<thead>
									<tr>
										<th>Item</th>
										<th>Qty</th>
										<th>Price</th>
										<th>Line Total</th>
										<th></th>
									</tr>
								</thead>
								<tbody>
									{orderItems.map((item) => (
										<tr key={item.sku}>
											<td>{item.name}</td>
											<td style={{ width: "100px" }}>
												<input
													type="number"
													min="1"
													className="form-control form-control-sm"
													value={item.qty}
													onChange={(e) =>
														updateQty(item.sku, Number(e.target.value))
													}
												/>
											</td>
											<td>${item.price}</td>
											<td>${item.price * item.qty}</td>
											<td>
												<button
													className="btn btn-sm btn-link text-danger"
													onClick={() => removeItem(item.sku)}
												>
													Remove
												</button>
											</td>
										</tr>
									))}
								</tbody>
							</table>

							<div className="d-flex justify-content-end mb-4">
								<h5 className="fw-bold">Total: ${total}</h5>
							</div>

							<div className="bxp-card p-4 mb-4">
								<h6 className="fw-bold">Ship To</h6>
								<p className="mb-0">{client.institution}</p>
								<p className="mb-0">{client.shippingAddress}</p>
								<p className="text-muted small mb-0">
									{client.contactName} &middot; {client.email}
								</p>
							</div>

							<p className="text-muted small">
								Submitting this request does not charge you. Our team will
								confirm availability and send an invoice for payment.
							</p>

							<div className="d-flex gap-2">
								<button
									className="btn bxp-btn-primary"
									onClick={handleSubmit}
								>
									Submit Order Request
								</button>
								<a href={mailtoHref} className="btn btn-outline-secondary">
									<i className="fas fa-envelope me-1"></i>
									Email This Order
								</a>
							</div>
						</>
					)}
				</div>
			</div>
		</div>
	);
};

OrderRequest.propTypes = {
	onNavigate: PropTypes.func.isRequired
};

export default OrderRequest;
