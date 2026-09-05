import React, { createContext, useState } from "react";
import PropTypes from "prop-types";

export const OrderContext = createContext(null);

export const OrderProvider = ({ children }) => {
	const [client, setClient] = useState(null);
	const [orderItems, setOrderItems] = useState([]);

	const addItem = (item) => {
		setOrderItems((prev) => {
			const existing = prev.find((i) => i.sku === item.sku);
			if (existing) {
				return prev.map((i) =>
					i.sku === item.sku ? { ...i, qty: i.qty + item.qty } : i
				);
			}
			return [...prev, item];
		});
	};

	const removeItem = (sku) => {
		setOrderItems((prev) => prev.filter((i) => i.sku !== sku));
	};

	const updateQty = (sku, qty) => {
		setOrderItems((prev) =>
			prev.map((i) => (i.sku === sku ? { ...i, qty } : i))
		);
	};

	const clearOrder = () => setOrderItems([]);

	return (
		<OrderContext.Provider
			value={{
				client,
				setClient,
				orderItems,
				addItem,
				removeItem,
				updateQty,
				clearOrder
			}}
		>
			{children}
		</OrderContext.Provider>
	);
};

OrderProvider.propTypes = {
	children: PropTypes.node
};
