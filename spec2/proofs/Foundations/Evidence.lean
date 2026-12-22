namespace ProductStudy

-- The traversal is supplied in the canonical order of the *complete* type.
-- E k can depend on k, so heterogeneous components have different operations.
-- No equality of all implementations of a constraint is assumed. The pieces
-- must agree with the same chosen family of implementations.
variable {E : Nat → Type}
def assemble (order : List Nat) (dict : (k : Nat) → E k) : List (Sigma E) :=
  order.map fun k => ⟨k, dict k⟩

def combine (known : List Nat) (visible extra : (k : Nat) → E k) (k : Nat) : E k :=
  if k ∈ known then visible k else extra k

theorem coherent (order known : List Nat) (full visible extra : (k : Nat) → E k)
    (left : ∀ k ∈ order, k ∈ known → visible k = full k)
    (right : ∀ k ∈ order, k ∉ known → extra k = full k) :
    assemble order (combine known visible extra) = assemble order full := by
  apply List.map_congr_left
  intro k hk
  have eq : combine known visible extra k = full k := by
    unfold combine
    split
    · apply left k hk; assumption
    · apply right k hk; assumption
  exact congrArg (fun d => Sigma.mk k d) eq

-- This also covers changing the partition between definitions, for any
-- deterministic consumer of the resulting ordered list of operations.
theorem stable {R : Type} (consume : List (Sigma E) → R)
    (order k1 k2 : List Nat) (full v1 e1 v2 e2 : (k : Nat) → E k)
    (l1 : ∀ k ∈ order, k ∈ k1 → v1 k = full k)
    (r1 : ∀ k ∈ order, k ∉ k1 → e1 k = full k)
    (l2 : ∀ k ∈ order, k ∈ k2 → v2 k = full k)
    (r2 : ∀ k ∈ order, k ∉ k2 → e2 k = full k) :
    consume (assemble order (combine k1 v1 e1)) =
    consume (assemble order (combine k2 v2 e2)) := by
  rw [coherent order k1 full v1 e1 l1 r1,coherent order k2 full v2 e2 l2 r2]

-- Given evidence for all positions, recover any requested implementation.
def These (keys : List Nat) (D : Nat → Type) := (k : Nat) → k ∈ keys → D k
def restrict {a b : List Nat} (sub : a ⊆ b) (d : These b E) : These a E :=
  fun i hi => d i (sub hi)
def restore (a b : List Nat) (left : These a E)
    (right : These (b.filter (· ∉ a)) E) : These b E :=
  fun i hi => if h : i ∈ a then left i h else
    right i (List.mem_filter.mpr ⟨hi,decide_eq_true h⟩)
theorem recover (a b : List Nat) (sub : a ⊆ b) (d : These b E) :
    restore a b (restrict sub d) (restrict (fun _ h => (List.mem_filter.mp h).1) d) = d := by
  funext k h
  unfold restore
  split <;> rfl

def allOn (ks : List Nat) (P : Nat → Prop) := ∀ k ∈ ks, P k

-- An operation on the known fields alone gives the wrong equality.
example : allOn [1] (fun k => k ≠ 0) ∧ ¬ allOn [0,1] (fun k => k ≠ 0) := by
  simp [allOn]
-- Joining the known fields before the extra ones need not preserve order.
example : ([1] : List Nat) ++ [0] ≠ [0,1] := by decide
end ProductStudy
