import Methods.Dotted
namespace CallStudy
namespace Waiting
open Routes Visible Solver Schedule

-- A vertex is a single fact or an irreversible decision. Separate
-- independent pieces of a signature have different vertices. A missing
-- vertex denotes an unavailable prerequisite at this boundary.
abbrev Deps := Nat → List Nat
def wave (d : Deps) (xs known : List Nat) :=
  xs.filter fun x => (d x).all (fun y => known.contains y)

def rounds (d : Deps) (xs : List Nat) : Nat → List Nat
  | 0 => []
  | n+1 => wave d xs (rounds d xs n)

def close (d : Deps) (xs : List Nat) := rounds d xs xs.length

theorem eligible (d xs x n) :
    x ∈ rounds d xs (n+1) ↔ x ∈ xs ∧ ∀ y ∈ d x, y ∈ rounds d xs n := by
  simp [rounds,wave,List.all_eq_true]

theorem subfilter (p q : Nat → Bool) (xs : List Nat)
    (h : ∀ x, p x → q x) : (xs.filter p).Sublist (xs.filter q) := by
  induction xs with
  | nil => simp
  | cons x xs ih =>
    by_cases a : p x
    · simpa [a,h x a] using ih.cons_cons x
    · by_cases b : q x
      · simpa [a,b] using ih.cons x
      · simpa [a,b] using ih

theorem growing (d xs n) : (rounds d xs n).Sublist (rounds d xs (n+1)) := by
  induction n with
  | zero => simp [rounds]
  | succ n ih =>
    rw [rounds,rounds]
    apply subfilter
    intro x h
    simp only [List.all_eq_true,List.contains_iff_mem] at *
    exact fun y m => ih.subset (h y m)

theorem bounded (d xs n) : (rounds d xs n).length ≤ xs.length := by
  cases n with
  | zero => simp [rounds]
  | succ n => exact List.length_filter_le _ _

theorem progress (d xs n) :
    rounds d xs n = rounds d xs (n+1) ∨ n < (rounds d xs (n+1)).length := by
  have s := growing d xs n
  have a := s.length_le
  by_cases b : (rounds d xs n).length = (rounds d xs (n+1)).length
  · exact .inl (s.eq_of_length b)
  induction n with
  | zero => right; omega
  | succ n ih =>
    rcases ih (growing d xs n) (growing d xs n).length_le (by
      intro h
      have e := (growing d xs n).eq_of_length h
      exact b (congrArg List.length (congrArg (wave d xs) e))) with h|h
    · exact .inl (congrArg (wave d xs) h)
    · right; omega

theorem finished (d xs x) :
    x ∈ close d xs ↔ x ∈ xs ∧ ∀ y ∈ d x, y ∈ close d xs := by
  have e := (progress d xs xs.length).resolve_right (Nat.not_lt_of_le (bounded d xs _))
  unfold close
  exact (show x ∈ rounds d xs xs.length ↔ x ∈ rounds d xs (xs.length+1) by rw [e]).trans
    (eligible ..)

-- Least closed set. A cycle with no independent evidence cannot start.
theorem least (d xs) (P : Nat → Prop)
    (step : ∀ x ∈ xs, (∀ y ∈ d x, P y) → P x) (x) (h : x ∈ close d xs) : P x := by
  unfold close at h
  generalize xs.length = n at h
  induction n generalizing x with
  | zero => simp [rounds] at h
  | succ n ih =>
    obtain ⟨m,e⟩ := (eligible ..).mp h
    exact step x m (fun y a => ih y (e y a))

theorem extend (d e : Deps) (xs ys : List Nat) (p : xs ⊆ ys)
    (q : ∀ x ∈ xs, e x ⊆ d x) : close d xs ⊆ close e ys := by
  intro x h
  exact least d xs (· ∈ close e ys) (fun z m u =>
    (finished ..).mpr ⟨p m,fun y a => u y (q z m a)⟩) x h

theorem order (d : Deps) (p : xs.Perm ys) (x) :
    x ∈ close d xs ↔ x ∈ close d ys :=
  ⟨fun m => extend d d _ _ p.subset (by simp) m,
   fun m => extend d d _ _ p.symm.subset (by simp) m⟩

inductive Needs (d : Deps) : Nat → Nat → Prop
  | edge (h : y ∈ d x) : Needs d x y
  | next (h : y ∈ d x) (r : Needs d y z) : Needs d x z

theorem held (r : Needs d x y) (h : y ∉ close d xs) : x ∉ close d xs := by
  intro a
  induction r with
  | edge e => exact h (((finished ..).mp a).2 _ e)
  | next e _ ih => exact ih h (((finished ..).mp a).2 _ e)

-- Extending a solved early system by facts preserves a read route.
-- Additional facts can arrive in any order.
theorem additional (a : BestEarly ps js s) (b : BestEarly qs ks t)
    (p : ps ⊆ qs) (q : js ⊆ ks) (x : Site) (h : route s x = some op) :
    route t x = some op := by
  apply fixedRoute _ x h
  apply a.2
  refine ⟨?_,fun j m => b.1.2 _ (q m)⟩
  exact (OpenMatch.byMembership ..).mpr fun z m => (OpenMatch.byMembership ..).mp b.1.1 z (p m)

-- Restating a derived fact as an equation, with the jobs unchanged.
theorem weaker (j : Job) (h : holds r s j) : holds true s j := by
  cases r with
  | true => exact h
  | false =>
    cases j with
    | name t =>
      simp only [holds,Lookup.met] at *
      split at h <;> simp_all
    | edge x y =>
      simp only [holds, Bool.false_eq_true, ↓reduceIte] at *
      rcases h with e|p
      · exact .inl e
      · exact .inr ⟨Shape.hole,by simpa only [identity] using p⟩

theorem restate (a : BestEarly ps js s) (fact : solves s extra) (r u) :
    modelsAll r (ps ++ extra) js u ↔ modelsAll r ps js u := by
  constructor
  · exact fun h => ⟨((Lookup.concat ..).mp h.1).1,h.2⟩
  · intro h
    have f := a.2 u ⟨h.1,fun j m => weaker j (h.2 j m)⟩
    refine ⟨(Lookup.concat ..).mpr ⟨h.1,?_⟩,h.2⟩
    apply (OpenMatch.byMembership ..).mpr
    intro p m
    have e := congrArg (act u) ((OpenMatch.byMembership ..).mp fact p m)
    rw [←comp,←comp,show act u ∘ s = u from funext f] at e
    exact e

theorem samePrincipal (a : BestEarly ps js s) (fact : solves s extra) :
    BestEarly (ps ++ extra) js s :=
  ⟨(restate a fact ..).mpr a.1,fun u h => a.2 u ((restate a fact ..).mp h)⟩

-- A pre-established fact can be promoted to a seed if it was already
-- derivable. No other readiness decision changes.
theorem preseed (d : Deps) (xs) (v : Nat) (h : v ∈ close d xs) (x) :
    x ∈ close (fun k => if k = v then [] else d k) xs ↔ x ∈ close d xs := by
  constructor
  · apply least _ xs (· ∈ close d xs)
    intro k m waiting
    by_cases a : k = v
    · exact a.symm ▸ h
    · exact (finished ..).mpr ⟨m,by simpa [a] using waiting⟩
  · exact fun m => extend d _ xs xs (by simp)
      (by intro k _; split <;> simp) m

end Waiting
end CallStudy
