import React from "react";
import PropTypes from "prop-types";

const Landing = ({ onNavigate }) => {
	return (
		<div className="bxp-landing">
			<div className="container py-5">
				<div className="row justify-content-center text-center">
					<div className="col-lg-8">
						<span className="badge bxp-badge-accent mb-3">New Division</span>
						<h1 className="fw-bold mb-3">Sports &amp; Performance Research</h1>
						<p className="lead text-white-50 mb-4">
							Bio X Performance is expanding into sports and performance
							compound research, offering the same &ge;99% purity standard
							and third-party Certificates of Analysis our clients already
							rely on.
						</p>
						<p className="text-white-50 mb-4">
							This catalog is available exclusively to licensed, regulated
							research institutions. Apply for client access to view pricing
							and put together a research order.
						</p>
						<a
							href="#"
							className="btn btn-lg bxp-btn-primary"
							onClick={(e) => {
								e.preventDefault();
								onNavigate("apply");
							}}
						>
							Apply for Client Access
						</a>
					</div>
				</div>
			</div>
		</div>
	);
};

Landing.propTypes = {
	onNavigate: PropTypes.func.isRequired
};

export default Landing;
