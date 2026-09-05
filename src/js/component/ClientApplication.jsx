import React, { useContext, useState } from "react";
import PropTypes from "prop-types";
import { OrderContext } from "../context/OrderContext.jsx";

const initialForm = {
	institution: "",
	licenseNumber: "",
	contactName: "",
	title: "",
	email: "",
	phone: "",
	shippingAddress: "",
	intendedUse: "",
	certify: false
};

const ClientApplication = ({ onNavigate }) => {
	const { setClient } = useContext(OrderContext);
	const [form, setForm] = useState(initialForm);
	const [error, setError] = useState("");

	const handleChange = (field) => (e) => {
		const value = e.target.type === "checkbox" ? e.target.checked : e.target.value;
		setForm((prev) => ({ ...prev, [field]: value }));
	};

	const handleSubmit = (e) => {
		e.preventDefault();

		const requiredFields = [
			"institution",
			"licenseNumber",
			"contactName",
			"email",
			"shippingAddress",
			"intendedUse"
		];
		const missing = requiredFields.some((field) => !form[field].trim());

		if (missing || !form.certify) {
			setError(
				"Please complete all required fields and confirm the certification below before submitting."
			);
			return;
		}

		setError("");
		setClient({ ...form, submittedAt: new Date().toISOString() });
		onNavigate("catalog");
	};

	return (
		<div className="container py-5">
			<div className="row justify-content-center">
				<div className="col-lg-8">
					<h2 className="fw-bold mb-2">Apply for Client Access</h2>
					<p className="text-muted mb-4">
						Access to the Sports &amp; Performance research catalog is
						limited to licensed, regulated research institutions. Tell us
						about your organization and we&rsquo;ll set you up with client
						pricing.
					</p>

					{error && <div className="alert alert-danger">{error}</div>}

					<form onSubmit={handleSubmit} className="bxp-card p-4">
						<div className="row g-3">
							<div className="col-md-6">
								<label className="form-label">Institution / Organization *</label>
								<input
									type="text"
									className="form-control"
									value={form.institution}
									onChange={handleChange("institution")}
								/>
							</div>
							<div className="col-md-6">
								<label className="form-label">
									Research License / Registration # *
								</label>
								<input
									type="text"
									className="form-control"
									value={form.licenseNumber}
									onChange={handleChange("licenseNumber")}
								/>
							</div>
							<div className="col-md-6">
								<label className="form-label">Contact Name *</label>
								<input
									type="text"
									className="form-control"
									value={form.contactName}
									onChange={handleChange("contactName")}
								/>
							</div>
							<div className="col-md-6">
								<label className="form-label">Title / Role</label>
								<input
									type="text"
									className="form-control"
									value={form.title}
									onChange={handleChange("title")}
								/>
							</div>
							<div className="col-md-6">
								<label className="form-label">Email *</label>
								<input
									type="email"
									className="form-control"
									value={form.email}
									onChange={handleChange("email")}
								/>
							</div>
							<div className="col-md-6">
								<label className="form-label">Phone</label>
								<input
									type="tel"
									className="form-control"
									value={form.phone}
									onChange={handleChange("phone")}
								/>
							</div>
							<div className="col-12">
								<label className="form-label">Shipping Address *</label>
								<textarea
									className="form-control"
									rows="2"
									value={form.shippingAddress}
									onChange={handleChange("shippingAddress")}
								></textarea>
							</div>
							<div className="col-12">
								<label className="form-label">
									Intended Research Use *
								</label>
								<textarea
									className="form-control"
									rows="3"
									value={form.intendedUse}
									onChange={handleChange("intendedUse")}
								></textarea>
							</div>
							<div className="col-12">
								<div className="form-check">
									<input
										type="checkbox"
										className="form-check-input"
										id="certify"
										checked={form.certify}
										onChange={handleChange("certify")}
									/>
									<label className="form-check-label" htmlFor="certify">
										I certify that we are a licensed, regulated research
										institution and that all compounds purchased will be
										used solely for in-vitro / laboratory research, not
										for human or veterinary use.
									</label>
								</div>
							</div>
						</div>

						<button type="submit" className="btn bxp-btn-primary mt-4">
							Submit Application
						</button>
					</form>
				</div>
			</div>
		</div>
	);
};

ClientApplication.propTypes = {
	onNavigate: PropTypes.func.isRequired
};

export default ClientApplication;
