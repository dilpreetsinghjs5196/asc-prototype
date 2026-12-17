-- 195: Repairs the implant functions from 035. Safe to re-run. Needs 176.
-- Local/staging migration only; do not deploy to production without authorization.
--
-- 1. fn_search_implant_recalls failed on every call (patients/surgeries/surgeons columns that do not
--    exist) and did not check that the caller belongs to the facility.
-- 2. fn_amend_case_device failed on every call, accepted any column name, trusted a client-supplied
--    actor and did not check facility access.
-- 3. Case locking had no server function and nothing stopped direct edits to a locked case.
BEGIN;

-- 1. Recall search ---------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_search_implant_recalls(
    p_facility_id UUID,
    p_sku_id UUID DEFAULT NULL,
    p_catalog_number VARCHAR(50) DEFAULT NULL,
    p_lot_number VARCHAR(50) DEFAULT NULL,
    p_serial_number VARCHAR(50) DEFAULT NULL
)
RETURNS TABLE (
    case_device_id UUID,
    surgery_id BIGINT,
    surgery_date DATE,
    patient_id BIGINT,
    patient_name TEXT,
    surgeon_name TEXT,
    device_name VARCHAR(150),
    manufacturer VARCHAR(100),
    model_number VARCHAR(50),
    lot_number VARCHAR(50),
    serial_number VARCHAR(50),
    quantity_implanted INTEGER,
    sourcing_channel VARCHAR(30),
    usage_status VARCHAR(30)
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_catalog TEXT := NULLIF(upper(btrim(p_catalog_number)), '');
    v_lot TEXT := NULLIF(upper(btrim(p_lot_number)), '');
    v_serial TEXT := NULLIF(upper(btrim(p_serial_number)), '');
BEGIN
    IF NOT public.fn_rls_can_read_facility(p_facility_id) THEN
        RAISE EXCEPTION 'FORBIDDEN: no active membership for this facility' USING ERRCODE = '42501';
    END IF;
    IF p_sku_id IS NULL AND v_catalog IS NULL AND v_lot IS NULL AND v_serial IS NULL THEN
        RAISE EXCEPTION 'Enter a lot, serial or catalog number to search.' USING ERRCODE = '22023';
    END IF;

    RETURN QUERY
    SELECT
        cd.id,
        s.id::BIGINT,
        s.date::DATE,
        s.patient_id::BIGINT,
        COALESCE(NULLIF(btrim(p.name), ''), 'Patient #' || s.patient_id::TEXT, 'Patient not recorded')::TEXT,
        COALESCE(NULLIF(btrim(s.doctor_name), ''), NULLIF(btrim(surg.name), ''), 'Surgeon not recorded')::TEXT,
        cd.device_name,
        cd.manufacturer,
        cd.model_number,
        cd.lot_number,
        cd.serial_number,
        cd.quantity_implanted,
        cd.sourcing_channel,
        cd.usage_status
    FROM public.case_devices cd
    JOIN public.surgeries s ON s.id = cd.surgery_id
    LEFT JOIN public.patients p ON p.id = s.patient_id
    LEFT JOIN public.surgeons surg ON surg.id = s.surgeon_id
    WHERE cd.facility_id = p_facility_id
      AND cd.quantity_implanted > 0
      AND (p_sku_id IS NULL OR cd.sku_id = p_sku_id)
      AND (v_catalog IS NULL
           OR strpos(upper(cd.catalog_number), v_catalog) > 0
           OR strpos(upper(cd.model_number), v_catalog) > 0)
      AND (v_lot IS NULL OR upper(btrim(cd.lot_number)) = v_lot)
      AND (v_serial IS NULL OR upper(btrim(cd.serial_number)) = v_serial)
    ORDER BY s.date DESC, s.id, cd.id;
END;
$$;

-- 2. Corrections -----------------------------------------------------------------------------------
-- The correction is applied at once and logged as PENDING review. p_actor_id is kept for
-- compatibility and ignored: the actor is always the signed-in user.
CREATE OR REPLACE FUNCTION public.fn_amend_case_device(
    p_case_device_id UUID,
    p_field_name VARCHAR(60),
    p_new_value TEXT,
    p_reason_code VARCHAR(40),
    p_justification TEXT,
    p_actor_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_old public.case_devices%ROWTYPE;
    v_new public.case_devices%ROWTYPE;
    v_value TEXT := NULLIF(btrim(p_new_value), '');
    v_qty INTEGER;
    v_seq INTEGER;
    v_amendment_id UUID;
BEGIN
    SELECT * INTO v_old FROM public.case_devices WHERE id = p_case_device_id FOR UPDATE;
    IF NOT FOUND OR NOT public.fn_rls_can_write_facility(v_old.facility_id) THEN
        RAISE EXCEPTION 'FORBIDDEN: implant not found or not editable by this user' USING ERRCODE = '42501';
    END IF;
    IF length(btrim(COALESCE(p_justification, ''))) < 10 THEN
        RAISE EXCEPTION 'Justification must be at least 10 characters.' USING ERRCODE = '22023';
    END IF;
    v_new := v_old;

    CASE p_field_name
        WHEN 'lot_number' THEN v_new.lot_number := v_value;
        WHEN 'serial_number' THEN v_new.serial_number := v_value;
        WHEN 'device_name' THEN
            IF v_value IS NULL THEN
                RAISE EXCEPTION 'Device name cannot be blank.' USING ERRCODE = '22023';
            END IF;
            v_new.device_name := v_value;
        WHEN 'sourcing_channel' THEN v_new.sourcing_channel := v_value;
        WHEN 'quantity_opened', 'quantity_implanted', 'quantity_wasted', 'quantity_returned' THEN
            IF v_value IS NULL OR v_value !~ '^[0-9]{1,6}$' THEN
                RAISE EXCEPTION 'Quantity must be a whole number, zero or more.' USING ERRCODE = '22023';
            END IF;
            v_qty := v_value::INTEGER;
            -- Keep opened = implanted + wasted + returned, as the on-screen counters do.
            IF p_field_name = 'quantity_implanted' THEN
                v_new.quantity_implanted := v_qty;
                v_new.quantity_opened := v_qty + v_new.quantity_wasted + v_new.quantity_returned;
            ELSE
                IF p_field_name = 'quantity_opened' THEN v_new.quantity_opened := v_qty;
                ELSIF p_field_name = 'quantity_wasted' THEN v_new.quantity_wasted := v_qty;
                ELSE v_new.quantity_returned := v_qty;
                END IF;
                v_new.quantity_implanted := v_new.quantity_opened - v_new.quantity_wasted - v_new.quantity_returned;
            END IF;
            IF v_new.quantity_implanted < 0 OR v_new.quantity_opened < 1 THEN
                RAISE EXCEPTION 'Wasted plus returned cannot exceed opened, and at least one must be opened.'
                    USING ERRCODE = '22023';
            END IF;
            v_new.quantity := CASE WHEN v_new.quantity_implanted > 0 THEN v_new.quantity_implanted ELSE v_new.quantity_opened END;
            v_new.waste_reason := CASE WHEN v_new.quantity_wasted > 0 THEN COALESCE(v_old.waste_reason, 'OTHER_WASTE') END;
            v_new.usage_status := CASE
                WHEN v_new.quantity_implanted > 0 THEN 'IMPLANTED'
                WHEN v_new.quantity_wasted > 0 THEN 'CONTAMINATED_WASTED'
                ELSE 'DEFECTIVE_RETURNED' END;
        ELSE
            RAISE EXCEPTION 'Field % cannot be corrected here.', p_field_name USING ERRCODE = '22023';
    END CASE;

    IF p_field_name IN ('lot_number', 'serial_number')
       AND v_new.lot_number IS NULL AND v_new.serial_number IS NULL THEN
        RAISE EXCEPTION 'Keep a lot or serial number. It is needed to trace recalls.' USING ERRCODE = '22023';
    END IF;
    IF (to_jsonb(v_new) ->> p_field_name) IS NOT DISTINCT FROM (to_jsonb(v_old) ->> p_field_name) THEN
        RAISE EXCEPTION 'The new value is the same as the current value.' USING ERRCODE = '22023';
    END IF;

    UPDATE public.case_devices SET
        lot_number = v_new.lot_number,
        serial_number = v_new.serial_number,
        device_name = v_new.device_name,
        sourcing_channel = v_new.sourcing_channel,
        quantity = v_new.quantity,
        quantity_opened = v_new.quantity_opened,
        quantity_implanted = v_new.quantity_implanted,
        quantity_wasted = v_new.quantity_wasted,
        quantity_returned = v_new.quantity_returned,
        waste_reason = v_new.waste_reason,
        usage_status = v_new.usage_status,
        amendment_version = v_old.amendment_version + 1,
        updated_at = NOW()
    WHERE id = p_case_device_id;

    SELECT COALESCE(MAX(amendment_sequence), 0) INTO v_seq
    FROM public.case_device_amendments WHERE case_device_id = p_case_device_id;

    -- One ledger row per changed field: the requested field first, then any quantities it moved.
    INSERT INTO public.case_device_amendments (
        facility_id, case_device_id, surgery_id, amendment_sequence, field_name, old_value, new_value,
        reason_code, justification_text, cost_delta, charge_delta, amended_by, approval_status
    )
    SELECT v_old.facility_id, v_old.id, v_old.surgery_id,
           v_seq + row_number() OVER (ORDER BY (f.name <> p_field_name), f.name),
           f.name, to_jsonb(v_old) ->> f.name, to_jsonb(v_new) ->> f.name,
           p_reason_code, btrim(p_justification),
           CASE WHEN f.name = p_field_name THEN
               (v_new.quantity_implanted - v_old.quantity_implanted)
               * COALESCE(v_old.verified_acquisition_cost, v_old.unit_cost) ELSE 0 END,
           CASE WHEN f.name = p_field_name THEN
               (v_new.quantity_implanted - v_old.quantity_implanted) * v_old.charge_amount ELSE 0 END,
           auth.uid(), 'PENDING'
    FROM unnest(ARRAY['lot_number', 'serial_number', 'device_name', 'sourcing_channel', 'quantity_opened',
                      'quantity_implanted', 'quantity_wasted', 'quantity_returned', 'waste_reason',
                      'usage_status']) AS f(name)
    WHERE (to_jsonb(v_old) ->> f.name) IS DISTINCT FROM (to_jsonb(v_new) ->> f.name);

    SELECT id INTO v_amendment_id FROM public.case_device_amendments
    WHERE case_device_id = p_case_device_id AND amendment_sequence = v_seq + 1;

    RETURN jsonb_build_object(
        'success', TRUE,
        'amendment_id', v_amendment_id,
        'case_device_id', p_case_device_id,
        'sequence', v_seq + 1,
        'field_name', p_field_name,
        'old_value', to_jsonb(v_old) ->> p_field_name,
        'new_value', to_jsonb(v_new) ->> p_field_name
    );
END;
$$;

-- 3. Lock / unlock ---------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_set_case_implant_lock(
    p_surgery_id BIGINT,
    p_closed BOOLEAN,
    p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_facility UUID;
    v_count INTEGER;
BEGIN
    SELECT facility_id INTO v_facility FROM public.surgeries WHERE id = p_surgery_id;
    IF v_facility IS NULL OR NOT public.fn_rls_can_write_facility(v_facility) THEN
        RAISE EXCEPTION 'FORBIDDEN: case not found or not editable by this user' USING ERRCODE = '42501';
    END IF;
    IF p_closed IS NULL THEN
        RAISE EXCEPTION 'Lock state is required.' USING ERRCODE = '22023';
    END IF;
    IF NOT p_closed THEN
        IF NOT EXISTS (
            SELECT 1 FROM public.facility_memberships fm
            WHERE fm.user_id = auth.uid() AND fm.facility_id = v_facility AND fm.is_active = TRUE
              AND fm.role IN ('super_admin', 'org_admin', 'facility_admin', 'cfo', 'clinical_manager')
        ) THEN
            RAISE EXCEPTION 'FORBIDDEN: only an administrator, CFO or clinical manager can unlock a case'
                USING ERRCODE = '42501';
        END IF;
        IF length(btrim(COALESCE(p_reason, ''))) < 10 THEN
            RAISE EXCEPTION 'Unlock reason must be at least 10 characters.' USING ERRCODE = '22023';
        END IF;
    END IF;

    UPDATE public.case_devices SET
        is_closed = p_closed,
        closed_at = CASE WHEN p_closed THEN NOW() END,
        closed_by = CASE WHEN p_closed THEN auth.uid() END,
        updated_at = NOW()
    WHERE surgery_id = p_surgery_id AND facility_id = v_facility AND is_closed IS DISTINCT FROM p_closed;
    GET DIAGNOSTICS v_count = ROW_COUNT;
    IF v_count = 0 THEN
        RAISE EXCEPTION 'Nothing to change: the case has no implants recorded, or is already in that state.'
            USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.audit_logs (facility_id, table_name, record_id, action, actor_id, new_state, change_reason)
    VALUES (v_facility, 'case_devices', p_surgery_id::TEXT, 'EXECUTE', auth.uid(),
            jsonb_build_object('surgery_id', p_surgery_id, 'is_closed', p_closed, 'devices', v_count),
            CASE WHEN p_closed THEN 'IMPLANT_DOCUMENTATION_LOCKED'
                 ELSE 'IMPLANT_DOCUMENTATION_UNLOCKED: ' || btrim(p_reason) END);

    RETURN jsonb_build_object('success', TRUE, 'surgery_id', p_surgery_id, 'is_closed', p_closed, 'devices', v_count);
END;
$$;

-- Client roles cannot edit a locked case directly. The functions above run as the owner and pass.
-- SECURITY INVOKER on purpose: current_user must be the calling role.
CREATE OR REPLACE FUNCTION public.fn_guard_locked_case_devices()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
    IF current_user IN ('authenticated', 'anon') THEN
        IF TG_OP <> 'INSERT' AND OLD.is_closed THEN
            RAISE EXCEPTION 'This case is locked. Submit a correction instead.' USING ERRCODE = '42501';
        END IF;
        IF TG_OP <> 'DELETE' THEN
            IF NEW.is_closed OR NEW.closed_at IS NOT NULL OR NEW.closed_by IS NOT NULL THEN
                RAISE EXCEPTION 'Use the lock action to lock a case.' USING ERRCODE = '42501';
            END IF;
            IF EXISTS (SELECT 1 FROM public.case_devices cd WHERE cd.surgery_id = NEW.surgery_id AND cd.is_closed) THEN
                RAISE EXCEPTION 'This case is locked. Unlock it before adding implants.' USING ERRCODE = '42501';
            END IF;
        END IF;
    END IF;
    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_locked_case_devices ON public.case_devices;
CREATE TRIGGER trg_guard_locked_case_devices
    BEFORE INSERT OR UPDATE OR DELETE ON public.case_devices
    FOR EACH ROW EXECUTE FUNCTION public.fn_guard_locked_case_devices();

-- The correction ledger is written only by fn_amend_case_device.
DROP POLICY IF EXISTS "cda_modify" ON public.case_device_amendments;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.case_device_amendments FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.fn_search_implant_recalls(UUID, UUID, VARCHAR, VARCHAR, VARCHAR) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_amend_case_device(UUID, VARCHAR, TEXT, VARCHAR, TEXT, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_set_case_implant_lock(BIGINT, BOOLEAN, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_search_implant_recalls(UUID, UUID, VARCHAR, VARCHAR, VARCHAR) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_amend_case_device(UUID, VARCHAR, TEXT, VARCHAR, TEXT, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_set_case_implant_lock(BIGINT, BOOLEAN, TEXT) TO authenticated;

COMMIT;
