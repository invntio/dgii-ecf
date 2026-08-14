// Frappe loads this controller by convention beside the owned DocType.
// provider_type -> gateway base URL. Only MSeller exists today; add new
// providers here as they're onboarded (see dgii_ecf/providers/registry.py).
const PROVIDER_BASE_URLS = {
	MSeller: "https://ecf.api.mseller.app",
};

frappe.ui.form.on("ECF Provider Settings", {
	provider_type(frm) {
		const base_url = PROVIDER_BASE_URLS[frm.doc.provider_type];
		if (base_url) {
			frm.set_value("base_url", base_url);
		}
	},
	refresh(frm) {
		// These Password fields hold opaque gateway API keys, not user
		// passwords — the strength meter's zxcvbn crack-time estimate can
		// overflow orjson's 64-bit int range for long random keys and 500
		// the whole form (frappe.core.doctype.user.user.test_password_strength).
		["api_key_testecf", "api_key_certecf", "api_key_ecf", "password"].forEach(
			(fieldname) => {
				const field = frm.get_field(fieldname);
				if (field && field.disable_password_checks) {
					field.disable_password_checks();
				}
			}
		);

		if (frm.doc.circuit_state === "Open") {
			frm.dashboard.set_headline_alert(
				__("Provider calls are paused until {0}. Persisted e-CFs remain safe and will be reconciled automatically.", [
					frm.doc.circuit_open_until || __("the recovery probe"),
				]),
				"red"
			);
		} else if (frm.doc.circuit_state === "Half Open") {
			frm.dashboard.set_headline_alert(
				__("A provider recovery probe is in progress."),
				"orange"
			);
		} else if (frm.doc.last_provider_success_at) {
			frm.dashboard.set_headline_alert(
				__("Provider connection is healthy. Last success: {0}", [
					frm.doc.last_provider_success_at,
				]),
				"green"
			);
		}

		frm.add_custom_button(__("View Action Required e-CFs"), () => {
			frappe.set_route("List", "ECF Document Log", {
				company: frm.doc.company,
				operator_action_required: 1,
			});
		});
	},
});
