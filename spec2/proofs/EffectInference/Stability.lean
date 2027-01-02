import EffectInference.Singles
namespace Singles
variable {n : Nat}

def population (x : Env n) := ((List.finRange n).filter x).length

theorem shrink (s : List (Inc n)) (x : Env n) : le (next s x) x :=
  fun _ v => ((Bool.and_eq_true _ _).mp v).1

theorem descend (x y : Env n) (h : le x y) (neq : x ≠ y) :
    population x < population y := by
  have aux (l : List (Fin n)) : List.Sublist (l.filter x) (l.filter y) := by
    induction l with
    | nil => exact .slnil
    | cons i l ih =>
      cases a : x i <;> cases b : y i
      · simpa [a,b] using ih
      · simpa [a,b] using ih.cons i
      · exact False.elim (by have := h i a; simp [b] at this)
      · simpa [a,b] using ih.cons_cons i
  have sub := aux (List.finRange n)
  apply Nat.lt_of_le_of_ne sub.length_le
  intro eq
  have same := sub.eq_of_length eq
  apply neq
  funext i
  have t := congrArg (fun l : List (Fin n) => i ∈ l) same
  simpa using t

theorem stable (s : List (Inc n)) : next s (run s n) = run s n := by
  have count (k : Nat) (h : next s (run s k) ≠ run s k) :
      population (run s k) + k ≤ n := by
    induction k with
    | zero => simpa [population] using List.length_filter_le (run s 0) (List.finRange n)
    | succ j ih =>
      have d : next s (run s j) ≠ run s j := fun u => h (congrArg (next s) u)
      have l := descend _ _ (shrink s _) d
      specialize ih d
      rw [run]
      omega
  apply Classical.byContradiction
  intro h
  have d := descend _ _ (shrink s _) h
  have upper := count n h
  omega

theorem monotoneStep (s : List (Inc n)) (x y : Env n) (h : le x y) :
    le (next s x) (next s y) := by
  intro i on
  simp only [next,bad,Bool.and_eq_true,Bool.not_eq_true',List.any_eq_false] at on ⊢
  refine ⟨h i on.1,fun e m t => ?_⟩
  have a := on.2 e m
  cases b : e.r x
  · exact a ⟨by simp [b],t.2⟩
  · simp [e.mr x y h b] at t

-- Any fixed point of deletion lies below the synchronous answer.
theorem largestStable (s : List (Inc n)) (x : Env n) (h : next s x = x) (k : Nat) :
    le x (run s k) := by
  induction k with
  | zero => exact fun _ _ => rfl
  | succ j ih => rw [run]; simpa only [h] using monotoneStep s _ _ ih

theorem sameInputs (s t : List (Inc n)) (h : ∀ e, e ∈ s ↔ e ∈ t) (k : Nat) :
    run s k = run t k := by
  induction k with
  | zero => rfl
  | succ j ih =>
    rw [run,run,ih]
    funext i
    apply Bool.eq_iff_iff.mpr
    simp only [next,bad,Bool.and_eq_true,Bool.not_eq_true',List.any_eq_false,h]
end Singles
