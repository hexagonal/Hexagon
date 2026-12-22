namespace Visible
-- Constructor identities, rigid parameters and primitive types all get
-- distinct rigid symbols. Application can encode arbitrarily nested heads.
inductive Shape where
  | hole (n : Nat)
  | atom (n : Nat)
  | app (f a : Shape)
  deriving DecidableEq, Repr
open Shape
abbrev Sub := Nat → Shape
abbrev Equations := List (Shape × Shape)

def act (σ : Sub) : Shape → Shape
  | hole i => σ i
  | atom i => atom i
  | app f a => app (act σ f) (act σ a)

def weight : Shape → Nat
  | app f a => weight f + weight a + 1
  | _ => 1

def size : Equations → Nat
  | [] => 0
  | (s,t)::ps => weight s + weight t + size ps

def fv : Shape → List Nat
  | hole i => [i]
  | atom _ => []
  | app f a => fv f ++ fv a

def variables : Equations → List Nat
  | [] => []
  | (s,t)::ps => fv s ++ fv t ++ variables ps

def within (xs : List Nat) (ps : Equations) := ∀ i ∈ variables ps, i ∈ xs

def solves (ρ : Sub) : Equations → Prop
  | [] => True
  | (s,t)::ps => act ρ s = act ρ t ∧ solves ρ ps

def replace (i : Nat) (t : Shape) : Sub := fun x => if x = i then t else hole x

def applyAll (σ : Sub) (ps : Equations) : Equations :=
  ps.map fun p => (act σ p.1,act σ p.2)

theorem positive (t : Shape) : 0 < weight t := by cases t <;> simp [weight]
theorem identity (t : Shape) : act hole t = t := by induction t <;> simp_all [act]

theorem occurs (i : Nat) (t : Shape) (h : i ∈ fv t) (ρ : Sub) :
    weight (ρ i) ≤ weight (act ρ t) ∧ (hole i ≠ t → weight (ρ i) < weight (act ρ t)) := by
  induction t with
  | hole j => simp [fv] at h; subst j; simp [act]
  | atom => simp [fv] at h
  | app f a ih ik =>
    simp only [act,weight]
    rcases List.mem_append.mp h with l|r
    · have := (ih l).1; omega
    · have := (ik r).1; omega

theorem narrow (i : Nat) (t s : Shape) (y : Nat)
    (h : y ∈ fv (act (replace i t) s)) : y ∈ fv t ∨ (y ∈ fv s ∧ y ≠ i) := by
  induction s with
  | hole j =>
    by_cases e : j = i
    · subst j; exact Or.inl (by simpa [act,replace] using h)
    · simp [act,replace,e,fv] at h; subst j; simp [e,fv]
  | atom => simp [act,fv] at h
  | app f a ih ik =>
    simp only [act,fv,List.mem_append] at h ⊢
    rcases h with l|r
    · exact (ih l).imp_right (fun p => ⟨Or.inl p.1,p.2⟩)
    · exact (ik r).imp_right (fun p => ⟨Or.inr p.1,p.2⟩)

theorem reduced (ps : Equations) (i : Nat) (t : Shape) (y : Nat)
    (h : y ∈ variables (applyAll (replace i t) ps)) :
    y ∈ fv t ∨ (y ∈ variables ps ∧ y ≠ i) := by
  induction ps with
  | nil => contradiction
  | cons p ps ih =>
    rcases p with ⟨l,r⟩
    simp only [applyAll,List.map_cons,variables,List.mem_append] at h ⊢
    rcases h with (l'|r')|k
    · have := narrow i t l y l'; grind
    · have := narrow i t r y r'; grind
    · have := ih k; grind

theorem comp (ρ σ : Sub) (s : Shape) :
    act (act ρ ∘ σ) s = act ρ (act σ s) := by
  induction s <;> simp_all [act]

theorem substituted (ρ σ : Sub) (ps : Equations) :
    solves ρ (applyAll σ ps) ↔ solves (act ρ ∘ σ) ps := by
  induction ps with
  | nil => rfl
  | cons p ps ih =>
    rcases p with ⟨s,t⟩
    change (act ρ (act σ s) = act ρ (act σ t) ∧ solves ρ (applyAll σ ps)) ↔ _
    rw [ih, ←comp, ←comp]; rfl

theorem agrees (ρ : Sub) (i : Nat) (t : Shape) (h : ρ i = act ρ t) :
    act ρ ∘ replace i t = ρ := by
  funext j
  by_cases e : j = i <;> simp [replace,e,act,h]

theorem solved (i : Nat) (t : Shape) (h : i ∉ fv t) : act (replace i t) t = t := by
  generalize e : replace i t = σ
  have a : ∀ j ∈ fv t, σ j = hole j := by
    intro j hj
    have ne : j ≠ i := by intro eq; subst j; contradiction
    simp [←e,replace,ne]
  clear e h
  induction t with
  | atom => rfl
  | hole j => exact a j (by simp [fv])
  | app f x ih ik =>
    rw [act,ih (fun j h => a j (List.mem_append_left _ h)),
      ik (fun j h => a j (List.mem_append_right _ h))]
end Visible
