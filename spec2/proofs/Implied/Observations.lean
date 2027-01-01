import Implied.Links
namespace ConstraintStudy
namespace Observations
open Recipe Ty Fixed Examples Links

-- Exact equations only. Inspect existing subterms and retain obligations.
-- There is no rule for going from equal projected answers to equal owners.
inductive Related (ps : Eqs) : Ty → Ty → Prop
  | given {a b} : (a,b) ∈ ps → Related ps a b
  | refl (a) : Related ps a a
  | symm {a b} : Related ps a b → Related ps b a
  | trans {a b c} : Related ps a b → Related ps b c → Related ps a c
  | product {a b c e} (k) : Related ps a b → Related ps c e →
      Related ps (node k a c) (node k b e)
  | left {a b c e k} : Related ps (node k a c) (node k b e) → Related ps a b
  | right {a b c e k} : Related ps (node k a c) (node k b e) → Related ps c e
  | projectEq {a b} (p) : Related ps a b → Related ps (ask p a) (ask p b)

theorem sound {ps : Eqs} {a b : Ty} (d : Table) (s : Env) (h : holds d s ps)
    (q : Related ps a b) : run d s a = run d s b := by
  induction q with
  | given m => exact h _ m
  | refl => rfl
  | symm _ ih => exact ih.symm
  | trans _ _ l r => exact l.trans r
  | product _ _ _ l r => simp only [run,l,r]
  | left _ ih => exact (Ty.node.inj ih).2.1
  | right _ ih => exact (Ty.node.inj ih).2.2
  | projectEq _ _ ih => simp only [run,ih]

theorem expose {ps : Eqs} {t a b : Ty} {k : Nat} (d : Table) (s : Env) (h : holds d s ps)
    (r : Related ps t (node k a b)) :
    run d s t = node k (run d s a) (run d s b) := sound d s h r

-- A shared pair head exposes related children even if the terms naming
-- those children differ. No owner equality follows.
theorem neighbours {ps : Eqs} {t a b : Ty}
    (u : Related ps t (pair nat (item a))) (w : Related ps t (pair nat (item b))) :
    Related ps (item a) (item b) := .right (.trans (.symm u) w)

theorem inside {ps : Eqs} {d : Ty} (h : Related ps (item d) nat) :
    Related ps (pair int (item d)) (pair int nat) := .product _ (.refl _) h

-- Unbounded generation of NEW terms would be a separate rule.
-- A single pending obligation would justify arbitrarily many more.
def req : Nat → Ty
  | 0 => item y
  | n+1 => item (req n)
def growing := [(req 0,grow (req 1))]

theorem expands (s : Env) (h : holds table s growing) (n : Nat) :
    run table s (req n) = grow (run table s (req (n+1))) := by
  induction n with
  | zero => exact h (req 0,grow (req 1)) (List.mem_singleton_self _)
  | succ n ih =>
    change project table 0 (run table s (req n)) = _
    rw [ih]
    rfl

def height : Ty → Nat
  | ask _ t => height t + 1
  | _ => 0

theorem distinctRequests (i j : Nat) (h : req i = req j) : i = j := by
  have count (n : Nat) : height (req n) = n + 1 := by
    induction n with
    | zero => rfl
    | succ n ih => exact congrArg Nat.succ ih
  have e := congrArg height h
  rw [count,count] at e
  omega

theorem finiteType (t : Ty) : t ≠ grow (project table 0 t) := by
  induction t with
  | v | atom | ask => intro h; contradiction
  | node k a b ih _ =>
    intro h
    obtain ⟨e,f,_⟩ := Ty.node.inj h
    subst k
    exact ih f

theorem impossible (s : Env) : ¬holds table s growing := by
  intro h
  exact finiteType (run table s (req 0)) (expands s h 0)

-- Finite equality closure. Each productive step joins at least two
-- previously disjoint classes, equivalently adding a previously absent
-- pair of nodes from the fixed universe. Saturation needs no inverse.
abbrev Edge := Nat × Nat
def close (step : List Edge → Option Edge) (remaining seen : List Edge) : List Edge :=
  match step seen with
  | none => seen
  | some e => if _h : e ∈ remaining then close step (remaining.erase e) (e::seen) else seen
termination_by remaining.length
decreasing_by
  rw [List.length_erase_of_mem _h]
  have := List.length_pos_of_mem _h
  omega

theorem closedSound (terms : Nat → Ty) (ps : Eqs)
    (step : List Edge → Option Edge) (remaining seen : List Edge)
    (valid : ∀ l e, step l = some e → Related ps (terms e.1) (terms e.2))
    (known : ∀ e ∈ seen, Related ps (terms e.1) (terms e.2)) :
    ∀ e ∈ close step remaining seen, Related ps (terms e.1) (terms e.2) := by
  rw [close]
  split
  · exact known
  · rename_i e eq
    split
    · apply closedSound terms ps step _ _ valid
      intro p hp
      rcases List.mem_cons.mp hp with rfl|m
      · exact valid _ _ eq
      · exact known _ m
    · exact known
termination_by remaining.length
decreasing_by
  rename_i _e _ mem
  rw [List.length_erase_of_mem mem]
  have := List.length_pos_of_mem mem
  omega

-- A finite query may use a separately justified representative at a
-- node. Recurse only over the submitted term. Never chase the answer.
def readOnce (d : Table) (chosen : Ty → Option Ty) : Ty → Ty
  | v i => (chosen (v i)).getD (v i)
  | atom i => (chosen (atom i)).getD (atom i)
  | node k a b => (chosen (node k a b)).getD
      (node k (readOnce d chosen a) (readOnce d chosen b))
  | ask p a => (chosen (ask p a)).getD (project d p (readOnce d chosen a))

theorem faithful (d : Table) (s : Env) (ps : Eqs) (h : holds d s ps)
    (chosen : Ty → Option Ty)
    (valid : ∀ a b, chosen a = some b → Related ps a b)
    (z : Ty) : run d s (readOnce d chosen z) = run d s z := by
  have get (a alt : Ty) (k : run d s alt = run d s a) :
      run d s ((chosen a).getD alt) = run d s a := by
    cases e : chosen a with
    | none => exact k
    | some b => exact (sound d s h (valid a b e)).symm
  induction z with
  | v | atom => rw [readOnce]; exact get _ _ rfl
  | node k a b l r =>
    rw [readOnce]; apply get
    simp only [run,l,r]
  | ask p a ih =>
    rw [readOnce]; apply get
    rw [commute,ih]; rfl

#guard readOnce table (fun a => if a == item y then some (op nat) else none)
  (item (item y)) == nat
end Observations
end ConstraintStudy
