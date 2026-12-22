import Foundations.Defaults.Core
namespace Param

def Rel (m : Mode) (R : A → B → Prop) : (t : Ty) → Val A t → Val B t → Prop
  | .hole => R
  | .unit => Eq
  | .bool => Eq
  | .text => Eq
  | .order => Eq
  | .opt t => Observe.OptRel (Rel m R t)
  | .vec t => Bridge.Each (Rel m R t)
  | .pair s t => Observe.both (Rel m R s) (Rel m R t)
  | .arr s t => fun f g => ∀ x y, Rel m R s x y → Sim m (Rel m R t) (f x) (g y)

def EnvRel (m : Mode) (R : A → B → Prop) (ρ : Env A Γ) (σ : Env B Γ) :=
  ∀ {t} (i : Ref Γ t), Rel m R t (ρ i) (σ i)

variable {m : Mode} {R : A → B → Prop} {ρ : Env A Γ} {σ : Env B Γ}

theorem extend (h : EnvRel m R ρ σ) (p : Rel m R a x y) :
    EnvRel m R (push ρ x) (push σ y) := by
  intro t i
  cases i with
  | z => exact p
  | s j => exact h j

def limit (m : Mode) (n k : Nat) := n = k ∨ (m = .growth ∧ n ≤ k)
theorem unrollSim {n k : Nat} (lim : limit m n k)
    (s : (Val A a → Run (Val A b)) → Val A a → Run (Val A b))
    (t : (Val B a → Run (Val B b)) → Val B a → Run (Val B b))
    (step : ∀ f g, Rel m R (.arr a b) f g → Rel m R (.arr a b) (s f) (t g)) :
    Rel m R (.arr a b) (unroll s n) (unroll t k) := by
  induction n generalizing k with
  | zero =>
    intro x y _
    cases k with
    | zero => exact .more
    | succ =>
      rcases lim with e | ⟨h,_⟩
      · contradiction
      · exact .extend h
  | succ n ih =>
    cases k with
    | zero => unfold limit at lim; omega
    | succ k =>
      apply step
      apply ih
      unfold limit at *
      rcases lim with e | ⟨h,l⟩
      · exact .inl (by omega)
      · exact .inr ⟨h, by omega⟩

-- Fundamental lemma for every term, including all definable helper bodies.
theorem fundamental (e : Tm Γ t) (dev : Bool) {n k : Nat}
    (lim : limit m n k) (env : EnvRel m R ρ σ) :
    Sim m (Rel m R t) (eval dev n ρ e) (eval dev k σ e) := by
  induction e with
  | var i => exact .ret (env i)
  | unit | bool | text | order => exact .ret rfl
  | none => exact .ret Observe.OptRel.none
  | nil => exact .ret Bridge.Each.nil
  | some _ ih =>
    simp only [eval]
    exact seqSim (ih env) fun _ _ h => .ret (Observe.OptRel.some h)
  | maybe _ _ _ ih iz is =>
    simp only [eval]
    apply seqSim (ih env)
    intro x y h
    rw [Rel] at h
    cases h with
    | none => exact iz env
    | some u => exact is (extend env u)
  | cons _ _ ih it =>
    simp only [eval]
    exact seqSim (ih env) fun _ _ h => seqSim (it env) fun _ _ q => .ret (Bridge.Each.cons h q)
  | uncons _ _ _ ih iz is =>
    simp only [eval]
    apply seqSim (ih env)
    intro x y h
    rw [Rel] at h
    cases h with
    | nil => exact iz env
    | cons u v => exact is (extend (extend env (a := .vec _) v) u)
  | pair _ _ il ir =>
    simp only [eval]
    exact seqSim (il env) fun _ _ p => seqSim (ir env) fun _ _ q => .ret ⟨p,q⟩
  | fst _ ih =>
    simp only [eval]
    exact seqSim (ih env) fun _ _ h => .ret h.1
  | snd _ ih =>
    simp only [eval]
    exact seqSim (ih env) fun _ _ h => .ret h.2
  | ite _ _ _ ic iy ino =>
    simp only [eval]
    apply seqSim (ic env)
    intro x y h
    change x = y at h
    subst y
    cases (show Bool from x)
    · exact ino env
    · exact iy env
  | let1 _ _ ix ib =>
    simp only [eval]
    exact seqSim (ix env) fun _ _ h => ib (extend env h)
  | lam _ ib =>
    simp only [eval]
    apply Sim.ret
    intro x y h
    exact ib (extend env h)
  | app _ _ iff ix =>
    simp only [eval]
    exact seqSim (iff env) fun _ _ h => seqSim (ix env) h
  | recFn _ ib =>
    simp only [eval]
    apply Sim.ret
    apply unrollSim lim
    intro f g self x y h
    exact ib (extend (extend env self) h)
  | raise _ _ _ ih =>
    simp only [eval]
    apply seqSim (ih env)
    intro x y h
    change x = y at h
    subst y
    exact .fail
  | catchE _ k d _ ih ik =>
    simp only [eval]
    exact handleSim (ih env) k d fun _ => ik (extend env (a := .text) rfl)
  | write _ ih =>
    simp only [eval]
    apply seqSim (ih env)
    intro x y h
    change x = y at h
    subst y
    exact .emit (.ret rfl)
  | debug _ ih =>
    simp only [eval]
    split
    · apply seqSim (ih env)
      intro x y h
      change x = y at h
      subst y
      exact .emit (.ret rfl)
    · exact .ret rfl

theorem closedTerm (e : Tm [] t) (dev : Bool) (lim : limit m n k) (r : A → B → Prop) :
    Sim m (Rel m r t) (eval dev n (nilEnv A) e) (eval dev k (nilEnv B) e) :=
  fundamental e dev lim (fun {_} i => nomatch i)

end Param
