import Std
namespace Frontier

-- A finite set of declared heads need not exhaust any future program.
-- Nat denotes a fresh declaration identity within a kind, never a spelling.
inductive Kind | expected | fault deriving DecidableEq, Repr
inductive Head
  | tag (k : Kind) (id : Nat)
  | foreign
  deriving DecidableEq, Repr

def isFault : Head → Bool
  | .tag .fault _ => true
  | _ => false

-- P records observations below this head. A row test below a known tag
-- may inspect P. For a view, P must include independent view outcomes.
inductive Test (P : Type)
  | any
  | named (k : Kind) (id : Nat) (below : P → Bool)
  | faults
  | foreign
  | view (result : P → Bool)
  | alt (l r : Test P)

variable {P : Type}

-- root = true only for the selected outer alternative in a catch.
def accepts (root : Bool) (h : Head) (z : P) : Test P → Bool
  | .any => !(root && isFault h)
  | .named k i f => decide (h = .tag k i) && f z
  | .faults => isFault h
  | .foreign => decide (h = .foreign)
  | .view f => !(root && isFault h) && f z
  | .alt p q => accepts root h z p || accepts root h z q

-- Distribute the root rule over the outer alternatives before matching.
-- A view returning a fault classification is not permission to inspect a
-- raised fault. The gate must precede the view.
def explicit : Test P → Bool
  | .faults | .named .fault _ _ => true
  | .alt p q => explicit p || explicit q
  | _ => false

theorem gateSafety (h : Head) (z : P) (p : Test P) (f : isFault h) (yes : accepts true h z p) :
    explicit p := by
  induction p with
  | named k i g =>
    cases k with
    | fault => rfl
    | expected =>
      simp [accepts] at yes
      rw [yes.1] at f
      contradiction
  | alt p q ih ik =>
    simp only [accepts,Bool.or_eq_true] at yes
    simp only [explicit,Bool.or_eq_true]
    exact yes.imp ih ik
  | foreign => simp [accepts] at yes; subst h; contradiction
  | any | view => simp [accepts,f] at yes
  | faults => rfl

theorem sameOnExpected (h : Head) (z : P) (p : Test P) (f : isFault h = false) :
    accepts true h z p = accepts false h z p := by
  induction p <;> simp_all [accepts]

theorem dataTotal (h : Head) (z : P) : accepts false h z .any := rfl

theorem catchPair (h : Head) (z : P) :
    accepts true h z (.alt .any .faults) := by simp [accepts]

-- For every test, all identities from bound onwards are indistinguishable
-- within a kind at the same abstract payload observations.
def bound : Test P → Nat
  | .named _ i _ => i+1
  | .alt p q => max (bound p) (bound q)
  | _ => 0

theorem tailStable (p : Test P) (root : Bool) (z : P) (k : Kind)
    (i j : Nat) (a : bound p ≤ i) (b : bound p ≤ j) :
    accepts root (.tag k i) z p = accepts root (.tag k j) z p := by
  induction p with
  | named d n f =>
    simp [bound] at a b
    have hi : i ≠ n := by omega
    have hj : j ≠ n := by omega
    simp [accepts,hi,hj]
  | alt p q ih ik =>
    simp only [bound,Nat.max_le] at a b
    simp only [accepts,ih a.1 b.1,ik a.2 b.2]
  | any | faults | foreign | view => cases k <;> rfl

-- A gap is either an uncovered value (target = wildcard in data mode)
-- or a witness to usefulness of the next alternative. Matrix denotes the
-- disjunction of preceding unguarded rows plus earlier local alternatives.
def gap (root : Bool) (prior target : Test P) (h : Head) (z : P) :=
  accepts root h z target && !accepts root h z prior

def finite (n : Nat) : Head → Prop
  | .foreign => True
  | .tag _ i => i ≤ n

theorem finiteFrontier (root : Bool) (prior target : Test P) (n : Nat)
    (a : bound prior ≤ n) (b : bound target ≤ n) (domain : Head → Prop)
    (stable : ∀ k i, n ≤ i → domain (.tag k i) → domain (.tag k n)) :
    (∃ h z, domain h ∧ gap root prior target h z) ↔
    (∃ h z, finite n h ∧ domain h ∧ gap root prior target h z) := by
  constructor
  · rintro ⟨h,z,d,g⟩
    cases h with
    | foreign => exact ⟨.foreign,z,trivial,d,g⟩
    | tag k i =>
      by_cases e : i ≤ n
      · exact ⟨.tag k i,z,e,d,g⟩
      · have r : n ≤ i := by omega
        have t := tailStable target root z k i n (Nat.le_trans b r) b
        have p := tailStable prior root z k i n (Nat.le_trans a r) a
        exact ⟨.tag k n,z,Nat.le_refl _,stable k i r d,by simpa only [gap,t,p] using g⟩
  · rintro ⟨h,z,_,d,g⟩
    exact ⟨h,z,d,g⟩

def namesOnly : Test P → Prop
  | .named .. => True
  | .alt p q => namesOnly p ∧ namesOnly q
  | _ => False

theorem futureMiss (p : Test P) (a : namesOnly p) (root : Bool) (z : P)
    (k : Kind) (i : Nat) (n : bound p ≤ i) :
    accepts root (.tag k i) z p = false := by
  induction p with
  | named d j f =>
    simp [bound] at n
    have hi : i ≠ j := by omega
    simp [accepts,hi]
  | alt p q ih ik =>
    simp only [bound,Nat.max_le] at n
    simp [accepts,ih a.1 n.1,ik a.2 n.2]
  | _ => contradiction

-- A gate on an entire arm lets one fault alternative authorise every
-- other alternative to swallow faults, even those with different names.
def bad (h : Head) (p : Test Unit) :=
  (!isFault h || explicit p) && accepts false h () p

def trap : Test Unit := .alt .any (.named .fault 1 (fun _ => true))
theorem gateCounterexample :
    bad (.tag .fault 2) trap = true ∧ accepts true (.tag .fault 2) () trap = false :=
  ⟨rfl,rfl⟩
#guard accepts true (.tag .fault 1) () trap
#guard !accepts true (.tag .fault 2) () trap
#guard accepts false (.tag .fault 2) () trap
#guard accepts true .foreign () .any
#guard !accepts true .foreign () .faults
#guard !accepts true (.tag .expected 4) () (.named .expected 5 (fun _ => true))
end Frontier
