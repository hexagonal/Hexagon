/- Choosing permissions by testing each one alone. Self-contained.
   An inclusion is `l ≤ r`, both sides any monotone condition on the open permissions. -/
namespace Singles
variable {n : Nat}
abbrev Env (n : Nat) := Fin n → Bool
def le (x y : Env n) := ∀ i, x i = true → y i = true
def one (p : Fin n) : Env n := fun i => decide (i = p)
def Mono (f : Env n → Bool) := ∀ x y, le x y → f x = true → f y = true
structure Inc (n : Nat) where
  l : Env n → Bool
  r : Env n → Bool
  ml : Mono l
  mr : Mono r
def Valid (s : List (Inc n)) (x : Env n) := ∀ e ∈ s, e.l x = true → e.r x = true
def Widest (s : List (Inc n)) (x : Env n) := Valid s x ∧ ∀ y, Valid s y → le y x

-- Switch p off when p alone already needs something the current candidate cannot allow.
def bad (s : List (Inc n)) (cur : Env n) (p : Fin n) := s.any fun e => !e.r cur && e.l (one p)
def next (s : List (Inc n)) (cur : Env n) : Env n := fun p => cur p && !bad s cur p
def run (s : List (Inc n)) : Nat → Env n
  | 0 => fun _ => true
  | k+1 => next s (run s k)

theorem one_le {x : Env n} {p : Fin n} (h : x p = true) : le (one p) x := by
  intro i e; have q : i = p := of_decide_eq_true e; exact q ▸ h

theorem keeps (s : List (Inc n)) (cur y : Env n) (v : Valid s y) (h : le y cur) :
    le y (next s cur) := by
  intro p a
  simp only [next, bad, Bool.and_eq_true, Bool.not_eq_true', List.any_eq_false]
  refine ⟨h p a, fun e m b => ?_⟩
  have t := e.mr _ _ h (v e m (e.ml _ _ (one_le a) b.2))
  rw [b.1] at t; exact Bool.noConfusion t

theorem above (s : List (Inc n)) (k : Nat) (y : Env n) (v : Valid s y) : le y (run s k) := by
  induction k with
  | zero => exact fun _ _ => rfl
  | succ k ih => exact keeps s _ y v ih

-- Whatever passes the final check is the greatest answer.
theorem greatest (s : List (Inc n)) (k : Nat) (v : Valid s (run s k)) : Widest s (run s k) :=
  ⟨v, above s k⟩

-- When every limit is silence, the rule finds the greatest answer whenever there is one.
theorem complete (s : List (Inc n)) (quiet : ∀ e ∈ s, ∀ x, e.r x = false)
    (g : Env n) (w : Widest s g) : Valid s (run s 1) := by
  intro e m h
  have below : le (run s 1) g := by
    intro p a
    simp only [run, next, bad, Bool.true_and, Bool.not_eq_true', List.any_eq_false] at a
    have v : Valid s (one p) := by
      intro f mf b
      exact absurd (by simp [quiet f mf, b]) (a f mf)
    exact w.2 _ v p (by simp [one])
  have t := w.1 e m (e.ml _ _ below h)
  rw [quiet e m] at t; exact Bool.noConfusion t
end Singles
