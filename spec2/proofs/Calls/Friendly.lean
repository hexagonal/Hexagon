import Calls.Closure
namespace CallStudy
namespace Friendly
open Closure
-- Exact builtins, after fixing the shape. 0 Nat, 1 Int, 2 Dec, 3 Rat.
-- stored means one or more of the four permitted wrappers on this path.
def view (stored : Bool) (a b : Nat) : Prop := a ≤ b ∧ (stored = true → a = 2 → b ≠ 3)
instance (s : Bool) (a b : Nat) : Decidable (view s a b) := by unfold view; infer_instance
theorem refl (s : Bool) (a : Nat) : view s a a := ⟨Nat.le_refl _,by omega⟩
theorem trans {s : Bool} {a b c : Nat} (p : view s a b) (q : view s b c) : view s a c := by
  unfold view at *; grind
theorem antisymm {s : Bool} {a b : Nat} (p : view s a b) (q : view s b a) : a = b :=
  Nat.le_antisymm p.1 q.1
variable {V : Type}
def flow (s : Bool) (i j : V) : List (Rule V) :=
  [([(i,1)],(j,1)), ([(i,2)],(j,2)), ([(i,3)],(j,3))] ++
    if s then [([(i,2),(j,3)],(i,3))] else []
def follows (rs : List (Rule V)) (x : Env V) :=
  ∀ r ∈ rs, ready x r = true → holds x r.2 = true
theorem follows_append (rs ss : List (Rule V)) (x : Env V) :
    follows (rs ++ ss) x ↔ follows rs x ∧ follows ss x := by
  simp [follows,or_imp,forall_and]
theorem encode (s : Bool) (i j : V) (x : Env V) (hi : x i ≤ 3) (hj : x j ≤ 3) :
    follows (flow s i j) x ↔ view s (x i) (x j) := by
  cases s <;> simp [flow,follows,ready,holds,view] <;> grind

-- Forbid a single type (including gaps from an exact unary predicate).
def exclude (i : V) (k : Nat) : Rule V := ([(i,k)],(i,k+1))
theorem excluding (i : V) (k : Nat) (x : Env V) :
    follows [exclude i k] x ↔ x i ≠ k := by
  simp [follows,ready,holds,exclude]; omega

-- Equality of visible callback components admits no implicit wrapper.
theorem equality (i j : V) (x : Env V) (hi : x i ≤ 3) (hj : x j ≤ 3) :
    follows (flow false i j ++ flow false j i) x ↔ x i = x j := by
  rw [follows_append,encode _ _ _ _ hi hj,encode _ _ _ _ hj hi]
  simp [view]; omega

-- A single fixed edge type makes narrowing to an actually requested
-- destination exact, but there is a stronger result for arbitrary lists.
def common (s : Bool) (rs : List Nat) (a : Nat) := ∀ b ∈ rs, view s a b
def cap (s : Bool) (a b : Nat) :=
  if s && ((a == 2 && b == 3) || (a == 3 && b == 2)) then 1 else min a b
theorem meet (s : Bool) (a b c : Nat) (ha : a ≤ 3) (hb : b ≤ 3) :
    view s c (cap s a b) ↔ view s c a ∧ view s c b := by
  cases s <;> simp [cap,view] <;> grind
theorem bound (s : Bool) (a b : Nat) (ha : a ≤ 3) : cap s a b ≤ 3 := by
  unfold cap; split <;> omega
theorem intersection (s : Bool) (a : Nat) (rs : List Nat) (c : Nat)
    (ha : a ≤ 3) (h : ∀ b ∈ rs, b ≤ 3) :
    view s c (rs.foldl (cap s) a) ↔ common s (a::rs) c := by
  induction rs generalizing a with
  | nil => simp [common]
  | cons b rest ih =>
    rw [List.foldl_cons,ih _ (bound _ _ _ ha) (by simp_all),common]
    simp [common,meet s a b c ha (h b (by simp)),and_assoc]
theorem narrowest {s : Bool} {x : Nat} {rs : List Nat} (m : x ∈ rs) (h : common s rs x) (a : Nat) :
    view s a x ↔ common s rs a :=
  ⟨fun v b mb => trans v (h b mb),fun v => v x m⟩

-- A stored request for Rat has a hole at Dec. A scalar one does not.
theorem upper (s : Bool) (i : V) (k : Nat) (x : Env V) :
    (x i ≤ k ∧ follows (if s && k == 3 then [exclude i 2] else []) x) ↔
      view s (x i) k := by
  by_cases e : k = 3 <;> cases s <;> simp [e,view,follows] <;> grind [exclude,ready,holds]
end Friendly
end CallStudy
