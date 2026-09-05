import React, { useContext, useState } from "react";
import PropTypes from "prop-types";
import { OrderContext } from "../context/OrderContext.jsx";

const VARIANTS = [
	{ sku: "RETA-5MG", size: "5mg", price: 89 },
	{ sku: "RETA-10MG", size: "10mg", price: 149 },
	{ sku: "RETA-15MG", size: "15mg", price: 209 },
	{ sku: "RETA-20MG", size: "20mg", price: 269 }
];

const RetatrutideProduct = ({ onNavigate }) => {
	const { addItem } = useContext(OrderContext);
	const [variantSku, setVariantSku] = useState(VARIANTS[0].sku);
	const [qty, setQty] = useState(1);
	const [added, setAdded] = useState(false);

	const variant = VARIANTS.find((v) => v.sku === variantSku);

	const handleAdd = () => {
		addItem({
			sku: variant.sku,
			name: `Retatrutide ${variant.size}`,
			price: variant.price,
			qty: Number(qty)
		});
		setAdded(true);
		setTimeout(() => setAdded(false), 2000);
	};

	return (
		<div className="container py-5">
			<div className="row g-5">
				<div className="col-lg-7">
					<span className="badge bxp-badge-accent mb-2">
						Sports Performance
					</span>
					<h1 className="fw-bold">Retatrutide</h1>
					<p className="text-muted mb-3">
						GIP / GLP-1 / Glucagon Receptor Triagonist
					</p>

					<div className="d-flex gap-4 mb-4">
						<div>
							<div className="fw-bold text-bxp-accent">&ge;99.1% Purity</div>
						</div>
						<div>
							<div className="fw-bold">
								<i className="fas fa-file-alt me-1"></i>
								COA Available
							</div>
						</div>
					</div>

					<p>
						Retatrutide is offered for laboratory and in-vitro research
						applications exploring multi-receptor incretin pathways.
						Every lot is independently tested and shipped with a
						Certificate of Analysis confirming identity and purity.
					</p>

					<table className="table bxp-spec-table mt-4">
						<tbody>
							<tr>
								<th scope="row">Category</th>
								<td>Sports &amp; Performance Research</td>
							</tr>
							<tr>
								<th scope="row">Purity</th>
								<td>&ge;99.1%</td>
							</tr>
							<tr>
								<th scope="row">Certificate of Analysis</th>
								<td>Included with every order</td>
							</tr>
							<tr>
								<th scope="row">Storage</th>
								<td>Lyophilized, store at -20&deg;C</td>
							</tr>
							<tr>
								<th scope="row">Intended Use</th>
								<td>Licensed research institutions only</td>
							</tr>
						</tbody>
					</table>

					<div className="alert alert-secondary small mt-4">
						For licensed research institution use only. Not for human or
						veterinary use.
					</div>
				</div>

				<div className="col-lg-5">
					<div className="bxp-card p-4">
						<h5 className="fw-bold mb-3">Build Your Order</h5>

						<label className="form-label">Vial Size</label>
						<select
							className="form-select mb-3"
							value={variantSku}
							onChange={(e) => setVariantSku(e.target.value)}
						>
							{VARIANTS.map((v) => (
								<option key={v.sku} value={v.sku}>
									{v.size} &mdash; ${v.price} / vial
								</option>
							))}
						</select>

						<label className="form-label">Quantity</label>
						<input
							type="number"
							min="1"
							className="form-control mb-3"
							value={qty}
							onChange={(e) => setQty(e.target.value)}
						/>

						<div className="d-flex justify-content-between mb-3">
							<span className="text-muted">Line total</span>
							<span className="fw-bold">${variant.price * qty}</span>
						</div>

						<button className="btn bxp-btn-primary w-100" onClick={handleAdd}>
							Add to Order
						</button>
						{added && (
							<div className="text-success small mt-2">
								<i className="fas fa-check-circle me-1"></i>
								Added to your order
							</div>
						)}

						<button
							className="btn btn-link w-100 mt-2"
							onClick={() => onNavigate("order")}
						>
							Review Order &amp; Request Invoice
						</button>
					</div>
				</div>
			</div>
		</div>
	);
};

RetatrutideProduct.propTypes = {
	onNavigate: PropTypes.func.isRequired
};

export default RetatrutideProduct;
